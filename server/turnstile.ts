import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { store } from './store.ts';
import { AppError } from './security.ts';
import { config } from './config.ts';
const resultSchema = z.object({
  success: z.boolean(),
  hostname: z.string().optional(),
  action: z.string().optional(),
});
export const turnstileAdapter = { fetcher: fetch };
export async function verifyTurnstile(
  userId: string,
  requestId: string,
  inputHash: string,
  token: string,
  origin: string,
) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret)
    throw new AppError(503, 'Bot verification is not configured.', 'BOT_CHECK_UNAVAILABLE');
  if (!token || token.length > 2048)
    throw new AppError(
      400,
      'Complete the bot check before building your trip.',
      'BOT_CHECK_REQUIRED',
    );
  const allowed = config.frontendOrigins;
  const host = new URL(origin).hostname;
  if (config.production && !allowed.includes(origin))
    throw new AppError(403, 'This frontend origin is not allowed.');
  let result: z.infer<typeof resultSchema>;
  try {
    const response = await turnstileAdapter.fetcher(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret, response: token, idempotency_key: requestId }),
      },
    );
    if (!response.ok) throw new Error('Siteverify unavailable');
    result = resultSchema.parse(await response.json());
  } catch {
    throw new AppError(503, 'The bot check is unavailable. Please retry.', 'BOT_CHECK_UNAVAILABLE');
  }
  if (!result.success || result.hostname !== host || result.action !== 'generate')
    throw new AppError(
      400,
      'The bot check expired or failed. Please try it again.',
      'BOT_CHECK_FAILED',
    );
  const hash = createHash('sha256').update(token).digest('hex');
  const rows =
    await store.query(sql`INSERT INTO bot_tokens(token_hash,user_id,request_id,input_hash)
  VALUES(${hash},${userId}::uuid,${requestId}::uuid,${inputHash}) ON CONFLICT(token_hash) DO UPDATE SET token_hash=excluded.token_hash
  WHERE bot_tokens.user_id=excluded.user_id AND bot_tokens.request_id=excluded.request_id AND bot_tokens.input_hash=excluded.input_hash RETURNING token_hash`);
  if (!rows.length)
    throw new AppError(
      400,
      'This bot check was already used. Please try it again.',
      'BOT_CHECK_FAILED',
    );
}
