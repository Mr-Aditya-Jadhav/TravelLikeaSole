import { z } from 'zod';
import { AppError, publicUrl, safeUrl } from '../security.ts';
import { boundedJson, cleanText, botWall, providerError, socialUrl } from './http.ts';
import type {
  WebProvider,
  SearchInput,
  SearchOutput,
  ExtractOutput,
  ProviderUsage,
} from './contracts.ts';
const searchSchema = z.object({
  request_id: z.string().optional(),
  results: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
        content: z.string().default(''),
        published_date: z.string().nullable().optional(),
      }),
    )
    .max(20),
  usage: z.object({ credits: z.number().optional() }).optional(),
});
const extractSchema = z.object({
  request_id: z.string().optional(),
  results: z
    .array(
      z.object({
        url: z.string(),
        raw_content: z.string(),
        published_date: z.string().nullable().optional(),
      }),
    )
    .default([]),
  failed_results: z.array(z.object({ url: z.string(), error: z.unknown().optional() })).default([]),
  usage: z.object({ credits: z.number().optional() }).optional(),
});
const date = (value: string | null | undefined) =>
  value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const usage = (credits?: number): ProviderUsage => ({
  inputTokens: null,
  outputTokens: null,
  credits: credits ?? null,
});
export class Tavily implements WebProvider {
  constructor(
    private key?: string,
    public fetcher: typeof fetch = fetch,
    private validateUrl: (url: string) => Promise<string> = publicUrl,
    private clock: () => Date = () => new Date(),
  ) {}
  private async request(path: string, input: unknown) {
    const key = this.key || process.env.TAVILY_API_KEY;
    if (!key) throw new AppError(503, 'Tavily is not configured.', 'NOT_CONFIGURED');
    let response: Response;
    try {
      response = await this.fetcher('https://api.tavily.com/' + path, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(18000),
      });
    } catch {
      throw new AppError(
        502,
        'Tavily could not be reached. Available sources are retained.',
        'PROVIDER_CONNECTION',
      );
    }
    if (!response.ok) providerError(response.status, 'Tavily');
    return boundedJson(response);
  }
  async search(input: SearchInput): Promise<SearchOutput> {
    const news = input.topic === 'news',
      days = Math.max(1, Math.min(90, input.recencyDays || 30));
    const now = this.clock(),
      start = new Date(now.getTime() - days * 86400000);
    const raw = searchSchema.parse(
      await this.request('search', {
        query: input.query.slice(0, 500),
        topic: news ? 'news' : 'general',
        search_depth: 'basic',
        max_results: 6,
        chunks_per_source: 2,
        include_answer: false,
        include_raw_content: false,
        include_images: false,
        exclude_domains: [
          'instagram.com',
          'facebook.com',
          'tiktok.com',
          'youtube.com',
          'x.com',
          'twitter.com',
          'reddit.com',
        ],
        include_published_date: true,
        include_usage: true,
        ...(news
          ? {
              start_date: start.toISOString().slice(0, 10),
              end_date: new Date(now.getTime() + 86400000).toISOString().slice(0, 10),
              filter_by_published_date: true,
            }
          : { max_age_hours: 24 }),
      }),
    );
    const retrievedAt = this.clock().toISOString();
    return {
      requestId: raw.request_id ?? null,
      usage: usage(raw.usage?.credits),
      results: raw.results
        .filter(
          (r) =>
            safeUrl(r.url) &&
            !socialUrl(r.url) &&
            (!news ||
              (date(r.published_date) !== null &&
                Date.parse(r.published_date!) >= start.getTime() &&
                Date.parse(r.published_date!) <= now.getTime() + 300000)),
        )
        .map((r) => ({
          title: cleanText(r.title, 200),
          url: safeUrl(r.url)!,
          snippet: cleanText(r.content, 1400),
          publishedAt: date(r.published_date),
          retrievedAt,
          sourceType: news ? 'news' : 'web',
        })),
    };
  }
  async extract(urls: string[], question: string): Promise<ExtractOutput> {
    if (urls.length > 20)
      throw new AppError(400, 'Extract batches accept at most 20 URLs.', 'PROVIDER_INPUT');
    const validation = await Promise.allSettled(
      urls.map(async (url) => {
        const safe = safeUrl(url);
        if (!safe || socialUrl(safe))
          throw new AppError(400, 'A private or unsupported source URL was rejected.');
        return this.validateUrl(safe);
      }),
    );
    const validationErrors = validation.flatMap((r, i) =>
      r.status === 'rejected'
        ? [
            {
              url: safeUrl(urls[i]) || 'Unavailable source',
              reason: 'An unsafe, unsupported or inaccessible source was skipped.',
            },
          ]
        : [],
    );
    const selected = validation.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    if (!selected.length)
      return { results: [], errors: validationErrors, requestId: null, usage: usage() };
    const raw = extractSchema.parse(
      await this.request('extract', {
        urls: selected,
        query: question.slice(0, 500),
        chunks_per_source: 5,
        extract_depth: 'basic',
        format: 'markdown',
        include_images: false,
        include_published_date: true,
        include_usage: true,
        timeout: 12,
      }),
    );
    const results: ExtractOutput['results'] = [],
      errors: ExtractOutput['errors'] = validationErrors.concat(
        raw.failed_results.map((r) => ({
          url: safeUrl(r.url) || 'Unavailable source',
          reason: 'The source could not be extracted.',
        })),
      );
    for (const item of raw.results) {
      const url = safeUrl(item.url);
      if (!url || !selected.includes(url)) {
        errors.push({
          url: url || 'Unavailable source',
          reason: 'An unapproved redirect was skipped.',
        });
        continue;
      }
      const text = cleanText(item.raw_content),
        title = text.match(/^#\s+(.+)$/m)?.[1]?.slice(0, 200) || new URL(url).hostname;
      if (text.length < 60 || botWall(title, text)) {
        errors.push({ url, reason: 'A blocked, empty or bot-check page was skipped.' });
        continue;
      }
      results.push({
        url,
        title,
        text,
        publishedAt: date(item.published_date),
        retrievedAt: new Date().toISOString(),
        sourceType: 'web',
        category: 'attraction',
      });
    }
    return { results, errors, requestId: raw.request_id ?? null, usage: usage(raw.usage?.credits) };
  }
}
export const webProvider = new Tavily();
