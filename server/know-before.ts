import { createHash } from 'node:crypto';
import type { KnowItem, Candidate } from '../src/lib/research.ts';
import type { WebPage } from './providers/contracts.ts';
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
const same = (a: string, b: string) => {
  const first = words(a),
    second = words(b);
  return first.size > 0 && [...first].filter((w) => second.has(w)).length / first.size >= 0.7;
};
export function knowBefore(
  pages: WebPage[],
  candidates: Candidate[],
  social: KnowItem[],
): KnowItem[] {
  const news: KnowItem[] = pages
    .filter((p) => p.sourceType === 'news')
    .map((p) => ({
      id: createHash('sha256').update(p.url).digest('hex').slice(0, 24),
      kind: /closed|closure|strike|disruption|warning|advisory|typhoon|earthquake|運休|休業|台風/i.test(
        p.title + ' ' + p.text.slice(0, 500),
      )
        ? 'advisory'
        : 'news',
      title: p.title,
      summary: p.text.replace(/[#*_]/g, '').slice(0, 500),
      sourceType: 'news',
      sourceUrl: p.url,
      postDate: p.publishedAt,
      eventDate: null,
      eventTime: null,
      priceText: null,
      originalText: p.text.slice(0, 600),
      language: null,
      venue: null,
      retrievedAt: p.retrievedAt,
      verification: 'reported',
      corroboratingUrls: [],
    }));
  const merged = social.map((item) => {
    const match =
      item.eventDate &&
      item.eventTime &&
      candidates.find(
        (c) =>
          c.category === 'event' &&
          c.date === item.eventDate &&
          c.opensAt === item.eventTime &&
          same(item.title, c.name) &&
          (!item.venue || (c.location && same(item.venue, c.location))) &&
          pages.some((p) => p.url === c.url),
      );
    return match
      ? { ...item, verification: 'corroborated' as const, corroboratingUrls: [match.url] }
      : item;
  });
  return [...merged, ...news]
    .sort(
      (a, b) => Date.parse(b.postDate || b.retrievedAt) - Date.parse(a.postDate || a.retrievedAt),
    )
    .slice(0, 30);
}
