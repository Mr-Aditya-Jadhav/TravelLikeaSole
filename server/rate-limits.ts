import { createHmac, randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import { sql } from 'drizzle-orm';
import { store } from './store.ts';
import { AppError } from './security.ts';
export function opaque(value: string) {
  const key = process.env.COOKIE_SECRET;
  if (!key || key.length < 32)
    throw new AppError(503, 'Server identity configuration is unavailable.', 'NOT_CONFIGURED');
  return createHmac('sha256', key).update(value).digest('hex');
}
export const userScope = (user: string) => 'generation:user:' + opaque(user);
export const emailScope = (email: string) => 'generation:email:' + opaque(email);
export type Limit = { key: string; max: number; seconds: number };
export async function enforceLimits(limits: Limit[], requestId: string = randomUUID()) {
  const keys = limits.map((l) => l.key),
    caps = limits.map((l) => l.max),
    windows = limits.map((l) => l.seconds);
  const result = (
    await store.query<{ allowed: boolean; retry_after: number }>(sql`SELECT * FROM reserve_limits(
  ${keys}::text[],${caps}::integer[],${windows}::integer[],${requestId})`)
  )[0];
  if (!result?.allowed) {
    const error = new AppError(
      429,
      'Too many requests. Please wait before trying again.',
      'RATE_LIMITED',
    );
    error.retryAfter = result?.retry_after || 60;
    throw error;
  }
}
// Enable only after the documented two-project deployment check proves this header.
// Never trust arbitrary x-forwarded-for or fall back to the proxy's socket address.
export function verifiedClientIp(req: IncomingMessage) {
  if (process.env.CLIENT_IP_FORWARDING_VERIFIED !== 'true' || !process.env.VERCEL) return null;
  const value = req.headers['x-vercel-forwarded-for'];
  return typeof value === 'string' && isIP(value) ? value : null;
}
export async function generationLimit(
  userId: string,
  email: string | null,
  requestId: string,
  req: IncomingMessage,
) {
  const limits: Limit[] = [{ key: userScope(userId), max: 2, seconds: 86400 }];
  if (email) limits.push({ key: emailScope(email), max: 2, seconds: 86400 });
  const ip = verifiedClientIp(req);
  if (ip)
    limits.push({
      key: 'generation:ip:' + opaque(ip),
      max: envInteger('GENERATION_IP_LIMIT_24H', 30),
      seconds: 86400,
    });
  await enforceLimits(limits, requestId);
}
export function envInteger(name: string, fallback: number) {
  const v = Number(process.env[name]);
  return Number.isInteger(v) && v > 0 ? v : fallback;
}
export const lighterLimit = (user: string, operation: string, max: number, seconds = 60) =>
  enforceLimits([{ key: operation + ':' + opaque(user), max, seconds }]);
