import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { store } from '../store.ts';
import type { ProviderUsage } from './contracts.ts';
export async function recordUsage(
  runId: string,
  owner: string,
  provider: 'openai' | 'tavily' | 'apify',
  operation: string,
  providerId: string | null,
  usage: ProviderUsage,
  model: string | null = null,
  status = 'completed',
) {
  const record = {
    event: 'provider_usage',
    runId,
    provider,
    operation,
    model,
    providerId,
    ...usage,
    status,
  };
  console.info(JSON.stringify(record));
  try {
    await store.query(sql`INSERT INTO research_usage(id,user_id,run_id,owner,provider,operation,model,provider_id,input_tokens,output_tokens,credits,status)
  VALUES(${randomUUID()}::uuid,${owner}::uuid,${runId},${owner},${provider},${operation},${model},${providerId},${usage.inputTokens},${usage.outputTokens},${usage.credits},${status})`);
  } catch {
    console.warn('Provider usage persistence interrupted. Usage remains in the Vercel log.');
  }
}
