import { AppError } from '../security.ts';
export async function boundedJson(response: Response, maxBytes = 1500000): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader)
    throw new AppError(502, 'The provider returned no readable data.', 'PROVIDER_RESPONSE');
  const chunks: Uint8Array[] = [];
  let count = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.length;
      if (count > maxBytes)
        throw new AppError(
          502,
          'The provider response exceeded its safety limit.',
          'PROVIDER_RESPONSE',
        );
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError(502, 'The provider returned unreadable data.', 'PROVIDER_RESPONSE');
  }
}
export function providerError(status: number, provider: string): never {
  throw new AppError(
    status === 429 ? 503 : status >= 500 ? 502 : 503,
    provider + ' research is unavailable. Available results are retained.',
    status === 429 ? 'PROVIDER_RATE_LIMIT' : 'PROVIDER_UNAVAILABLE',
  );
}
export function cleanText(text: string, cap = 9000) {
  return text
    .replace(/<(script|style|form|nav)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .split('\n')
    .filter(
      (line) =>
        !/^\s*(?:accept all cookies|cookie preferences|subscribe to our newsletter|skip to (?:main )?content|sign in|log in|navigation|all rights reserved)\s*$/i.test(
          line.trim(),
        ),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, cap);
}
export const botWall = (title: string, text: string) =>
  /just a moment|access denied|attention required|captcha|verify (?:you are|that you)|are you a (?:robot|human)|checking your browser/i.test(
    title + ' ' + text.slice(0, 350),
  );
export const socialUrl = (url: string) =>
  /(?:^|\.)(?:instagram|facebook|tiktok|youtube|youtu|x|twitter|threads|reddit|pinterest)\.(?:com|be|net)$/i.test(
    new URL(url).hostname,
  );
