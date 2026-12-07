import { sql } from 'drizzle-orm';
import { store } from './store.ts';
import type { ResearchJob } from './jobs.ts';
const amount = (key: string) => {
  const raw = process.env[key];
  if (!raw?.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : NaN;
};
async function reserve(
  owner: string,
  runId: string,
  operation: string,
  key: string,
  attempt: string,
) {
  if (process.env.PROVIDER_KILL_SWITCH === 'true') return false;
  const cap = amount('PROVIDER_SPEND_CAP_USD'),
    runCap = amount('PROVIDER_RUN_SPEND_CAP_USD');
  if (cap === null && runCap === null) return true;
  const bound = amount(key);
  if (bound === null || !Number.isFinite(bound) || Number.isNaN(cap) || Number.isNaN(runCap))
    return false;
  return !!(
    await store.query<{ allowed: boolean }>(
      sql`SELECT reserve_provider_spend(${runId},${attempt + ':' + operation},${owner},${bound},${cap},${runCap}) AS allowed`,
    )
  )[0]?.allowed;
}
export const reserveModelBudget = (
  owner: string,
  runId: string,
  operation: string,
  speed: 'fast' | 'main',
  attempt: string,
) =>
  reserve(
    owner,
    runId,
    operation,
    speed === 'fast' ? 'PROVIDER_MODEL_FAST_RESERVE_USD' : 'PROVIDER_MODEL_MAIN_RESERVE_USD',
    attempt,
  );
export const reserveWebBudget = (
  owner: string,
  runId: string,
  operation: string,
  kind: 'search' | 'extract',
  attempt: string,
) =>
  reserve(
    owner,
    runId,
    operation,
    kind === 'search' ? 'PROVIDER_SEARCH_RESERVE_USD' : 'PROVIDER_EXTRACT_RESERVE_USD',
    attempt,
  );
export const reserveApifyBudget = (
  owner: string,
  runId: string,
  operation: string,
  attempt: string,
) => reserve(owner, runId, operation, 'PROVIDER_APIFY_RESERVE_USD', attempt);
export async function researchBudget(
  job: ResearchJob,
  attempt: string,
): Promise<{ allowed: boolean; reason?: string }> {
  if (process.env.PROVIDER_KILL_SWITCH === 'true')
    return {
      allowed: false,
      reason:
        'Research is paused by the provider kill switch. This is a partial plan from available evidence.',
    };
  const cap = amount('PROVIDER_SPEND_CAP_USD'),
    runCap = amount('PROVIDER_RUN_SPEND_CAP_USD');
  if (cap === null && runCap === null) return { allowed: true };
  if (Number.isNaN(cap) || Number.isNaN(runCap))
    return {
      allowed: false,
      reason:
        'Provider budget configuration needs attention. Available evidence is retained as a partial plan.',
    };
  if (!job.profileDone) return { allowed: true };
  let operation: string, reserveKey: string;
  if ((job.searchIndex || 0) < 6) {
    operation = 'search:' + (job.searchIndex || 0);
    reserveKey = 'PROVIDER_SEARCH_RESERVE_USD';
  } else if ((job.fetchIndex || 0) < (job.leads?.length || 0)) {
    operation = 'extract:' + (job.fetchIndex || 0);
    reserveKey = 'PROVIDER_EXTRACT_RESERVE_USD';
  } else return { allowed: true };
  const reserve = amount(reserveKey);
  if (reserve === null || !Number.isFinite(reserve))
    return {
      allowed: false,
      reason:
        'A provider cost bound is unknown. Research stopped before spending; available evidence is retained as a partial plan.',
    };
  operation = attempt + ':' + operation;
  const row = (
    await store.query<{ allowed: boolean }>(
      sql`SELECT reserve_provider_spend(${job.id},${operation},${job.owner},${reserve},${cap},${runCap}) AS allowed`,
    )
  )[0];
  return row?.allowed
    ? { allowed: true }
    : {
        allowed: false,
        reason:
          'The configured provider budget has been reached. This is a partial plan from available evidence.',
      };
}
