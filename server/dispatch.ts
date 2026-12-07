import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { advanceJob } from './jobs.ts';
import { config } from './config.ts';
import { AppError } from './security.ts';
export type Defer = (promise: Promise<unknown>) => void;
export function authenticateInternal(req: IncomingMessage) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret || ''}`),
    actual = Buffer.from(req.headers.authorization || '');
  if (
    !secret ||
    secret.length < 32 ||
    expected.length !== actual.length ||
    !timingSafeEqual(expected, actual)
  )
    throw new AppError(401, 'Unauthorized.', 'UNAUTHORIZED');
}
export async function dispatchJob(jobId: string, owner: string) {
  try {
    const result = await advanceJob(jobId, owner);
    if (!result.pending || !config.backendUrl || !process.env.CRON_SECRET) return;
    const target = new URL(config.backendUrl);
    if (
      target.protocol !== 'https:' ||
      target.username ||
      target.password ||
      target.pathname !== '/'
    )
      return;
    if (result.delay) await new Promise((resolve) => setTimeout(resolve, result.delay * 1000));
    await fetch(new URL('/api/internal/advance', target), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.CRON_SECRET}`,
        ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
          ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET }
          : {}),
      },
      body: JSON.stringify({ jobId, owner }),
    });
  } catch {
    console.warn('Job advancement interrupted; client polling can resume it.');
  }
}
