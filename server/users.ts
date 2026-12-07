import { randomBytes, randomInt, randomUUID, createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { store } from './store.ts';
import { AppError } from './security.ts';
import { config } from './config.ts';
import { styleSchema } from './schemas.ts';
import { opaque, enforceLimits, userScope, emailScope } from './rate-limits.ts';
import { emailAdapter, emailConfigured } from './email.ts';
import type { Defer } from './dispatch.ts';
import type { TravelStyle } from '../src/lib/planner.ts';
export type Identity = { userId: string; hash: string };
import type { SavedProfile } from '../src/lib/research.ts';
export const saveProfileSchema = z.object({
  name: z.string().trim().max(100).nullable(),
  preferences: styleSchema,
  consent: z.literal(true),
  version: z.number().int().positive(),
});
export const emailRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  purpose: z.enum(['recover', 'link']).default('recover'),
});
export const emailConfirmSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
});
export function cookie(res: ServerResponse, token: string) {
  res.setHeader(
    'Set-Cookie',
    `sole_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000${config.production ? '; Secure' : ''}`,
  );
}
export async function newIdentity(res: ServerResponse) {
  const token = randomBytes(32).toString('hex'),
    hash = opaque(token),
    userId = randomUUID();
  await store.query(sql`WITH u AS (INSERT INTO users(id) VALUES(${userId}::uuid) RETURNING id)
  INSERT INTO sessions(hash,user_id,expires_at) SELECT ${hash},id,now()+interval '90 days' FROM u`);
  cookie(res, token);
  return { userId, hash };
}
export async function findIdentity(hash: string): Promise<Identity | null> {
  const row = (
    await store.query<{ user_id: string }>(
      sql`SELECT user_id FROM sessions WHERE hash=${hash} AND expires_at>now()`,
    )
  )[0];
  return row ? { userId: row.user_id, hash } : null;
}
export async function profile(userId: string): Promise<SavedProfile> {
  const row = (
    await store.query<SavedProfile>(
      sql`SELECT id,name,email,preferences,version FROM users WHERE id=${userId}::uuid`,
    )
  )[0];
  if (!row)
    throw new AppError(
      401,
      'This browser session has expired. Refresh to continue.',
      'SESSION_EXPIRED',
    );
  return row;
}
export async function saveProfile(userId: string, input: z.infer<typeof saveProfileSchema>) {
  const rows =
    await store.query(sql`UPDATE users SET name=${input.name || null},preferences=${JSON.stringify(input.preferences)}::jsonb,
  consent_at=coalesce(consent_at,now()),updated_at=now(),version=version+1 WHERE id=${userId}::uuid AND version=${input.version} RETURNING id`);
  if (!rows.length)
    throw new AppError(409, 'Your saved profile changed. Refresh before saving.', 'STALE_VERSION');
  const inputHash = createHash('sha256').update(JSON.stringify(input.preferences)).digest('hex');
  await store.query(
    sql`UPDATE interpretation_cache SET saved=(input_hash=${inputHash}) WHERE owner=${userId}`,
  );
  return profile(userId);
}
export async function requestEmail(
  identity: Identity,
  input: z.infer<typeof emailRequestSchema>,
  defer: Defer,
) {
  // Configuration failure is identical for existing and unknown addresses.
  if (!emailConfigured())
    throw new AppError(
      503,
      'Email retrieval is unavailable. Please try later.',
      'EMAIL_UNAVAILABLE',
    );
  const emailKey = opaque(input.email);
  await enforceLimits([
    { key: 'email:session:' + opaque(identity.hash), max: 5, seconds: 3600 },
    { key: 'email:address:' + emailKey, max: 5, seconds: 3600 },
  ]);
  const current = await profile(identity.userId);
  if (input.purpose === 'link' && !current.preferences)
    throw new AppError(400, 'Choose to save your preferences before linking an email.');
  const existing = (
    await store.query<{ id: string }>(
      sql`SELECT id FROM users WHERE email=${input.email} AND preferences IS NOT NULL`,
    )
  )[0];
  const target = existing?.id || (input.purpose === 'link' ? identity.userId : null);
  const challengeId = randomUUID(),
    code = randomInt(0, 1000000).toString().padStart(6, '0');
  await store.query(sql`INSERT INTO email_codes(id,session_hash,user_id,email_key,purpose,code_hash,expires_at)
  VALUES(${challengeId}::uuid,${identity.hash},${target}::uuid,${emailKey},${input.purpose},${opaque(challengeId + ':' + code)},now()+interval '10 minutes')`);
  // The response never waits for SMTP, and never reveals whether a profile exists.
  if (target)
    defer(
      emailAdapter.sendCode(input.email, code).catch(async () => {
        await store.query(sql`DELETE FROM email_codes WHERE id=${challengeId}::uuid`);
        console.warn('One-time email delivery failed.');
      }),
    );
  return {
    challengeId,
    message:
      'If an eligible saved profile exists, a code will arrive shortly. For email linking, check the address you provided.',
  };
}
export async function confirmEmail(
  identity: Identity,
  input: z.infer<typeof emailConfirmSchema>,
  res: ServerResponse,
) {
  const challenge = (
    await store.query<{ user_id: string | null }>(
      sql`SELECT user_id FROM email_codes WHERE id=${input.challengeId}::uuid AND session_hash=${identity.hash}`,
    )
  )[0];
  const token = randomBytes(32).toString('hex');
  const rows = await store.query<{
    user_id: string | null;
  }>(sql`SELECT redeem_email_code(${input.challengeId}::uuid,${identity.hash},${opaque(input.email)},
  ${opaque(input.challengeId + ':' + input.code)},${input.email},${opaque(token)},${userScope(identity.userId)},
  ${userScope(challenge?.user_id || identity.userId)},${emailScope(input.email)}) AS user_id`);
  const id = rows[0]?.user_id;
  if (!id)
    throw new AppError(
      400,
      'The code is invalid or expired. Request a new code and try again.',
      'INVALID_CODE',
    );
  cookie(res, token);
  return profile(id);
}
export async function deleteMyData(identity: Identity, res: ServerResponse, defer: Defer) {
  await store.query(sql`WITH removed AS (DELETE FROM records WHERE owner=${identity.userId} RETURNING collection,id),
  leases AS (DELETE FROM job_leases WHERE job_id IN (SELECT id FROM removed WHERE collection='jobs')),
  requests AS (DELETE FROM research_requests WHERE owner=${identity.userId}),
  spend AS (UPDATE provider_spend SET owner='deleted' WHERE owner=${identity.userId}) DELETE FROM users WHERE id=${identity.userId}::uuid`);
  res.setHeader(
    'Set-Cookie',
    `sole_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${config.production ? '; Secure' : ''}`,
  );
}
