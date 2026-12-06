import { randomUUID } from 'node:crypto';
import { neon, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { sql, type SQL } from 'drizzle-orm';

neonConfig.fetchFunction = (input: RequestInfo | URL, init?: RequestInit) =>
  fetch(input, {
    ...init,
    signal: AbortSignal.any([AbortSignal.timeout(7000), ...(init?.signal ? [init.signal] : [])]),
  });

export type Executor = { execute(query: SQL): PromiseLike<{ rows: Record<string, unknown>[] }> };
export class Store {
  private executor?: Executor;
  constructor(executor?: Executor) {
    this.executor = executor;
  }
  use(executor: Executor) {
    this.executor = executor;
  }
  async query<T>(query: SQL): Promise<T[]> {
    if (!this.executor) {
      if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
      this.executor = drizzle(neon(process.env.DATABASE_URL));
    }
    return (await this.executor.execute(query)).rows as T[];
  }
  async get<T>(collection: string, id: string, owner?: string): Promise<T | null> {
    const rows = await this.query<{ payload: T }>(sql`SELECT payload FROM records
      WHERE collection=${collection} AND id=${id} ${owner === undefined ? sql`` : sql`AND owner=${owner}`}`);
    return rows[0]?.payload ?? null;
  }
  async list<T>(collection: string, owner?: string): Promise<T[]> {
    return (
      await this.query<{
        payload: T;
      }>(sql`SELECT payload FROM records WHERE collection=${collection}
      ${owner === undefined ? sql`` : sql`AND owner=${owner}`} ORDER BY updated_at DESC`)
    ).map((r) => r.payload);
  }
  async put(collection: string, id: string, owner: string, value: unknown, version = 1) {
    await this.query(sql`INSERT INTO records(collection,id,owner,payload,version)
      VALUES(${collection},${id},${owner},${JSON.stringify(value)}::jsonb,${version})
      ON CONFLICT(collection,id) DO UPDATE SET payload=excluded.payload,version=excluded.version,updated_at=now()
      WHERE records.owner=excluded.owner`);
  }
  async compareAndSet(
    collection: string,
    id: string,
    owner: string,
    expected: number,
    value: unknown,
  ): Promise<boolean> {
    return (
      (
        await this.query(sql`UPDATE records SET payload=${JSON.stringify(value)}::jsonb,
      version=${expected + 1},updated_at=now() WHERE collection=${collection} AND id=${id}
      AND owner=${owner} AND version=${expected} RETURNING id`)
      ).length === 1
    );
  }
  async remove(collection: string, id: string, owner: string) {
    await this.query(
      sql`DELETE FROM records WHERE collection=${collection} AND id=${id} AND owner=${owner}`,
    );
  }
  async request(owner: string, requestId: string) {
    return (
      (
        await this.query(
          sql`SELECT trip_id FROM research_requests WHERE owner=${owner} AND request_id=${requestId}`,
        )
      )[0] ?? null
    );
  }
  async deleteTrip(tripId: string, owner: string) {
    await this.query(sql`WITH trip AS (
      DELETE FROM records WHERE collection='trips' AND id=${tripId} AND owner=${owner} RETURNING id
    ), jobs AS (
      DELETE FROM records WHERE collection='jobs' AND owner=${owner} AND payload->>'tripId' IN (SELECT id FROM trip) RETURNING id
    ), leases AS (DELETE FROM job_leases WHERE job_id IN (SELECT id FROM jobs))
    DELETE FROM research_requests WHERE owner=${owner} AND trip_id IN (SELECT id FROM trip)`);
  }
  async requeueJob(
    jobId: string,
    owner: string,
    job: unknown,
    record: { trip: { id: string; version: number } },
    expected: number,
  ) {
    return (
      (
        await this.query(sql`WITH trip AS (
      UPDATE records SET payload=${JSON.stringify(record)}::jsonb,version=${record.trip.version},updated_at=now()
      WHERE collection='trips' AND id=${record.trip.id} AND owner=${owner} AND version=${expected}
      AND NOT EXISTS(SELECT 1 FROM job_leases WHERE job_id=${jobId} AND expires_at>now())
      AND EXISTS(SELECT 1 FROM records j WHERE j.collection='jobs' AND j.id=${jobId} AND j.owner=${owner}
        AND j.payload->>'status' IN ('done','failed','cancelled')) RETURNING id
    ) UPDATE records SET payload=${JSON.stringify(job)}::jsonb,updated_at=now()
      WHERE collection='jobs' AND id=${jobId} AND owner=${owner} AND EXISTS(SELECT 1 FROM trip) RETURNING id`)
      ).length === 1
    );
  }
  // One statement: concurrent duplicate submissions cannot leave orphan trips/jobs.
  async createResearch(
    owner: string,
    requestId: string,
    hash: string,
    tripId: string,
    trip: unknown,
    jobId: string,
    job: unknown,
  ) {
    await this.query(sql`WITH request AS (
      INSERT INTO research_requests(owner,request_id,input_hash,trip_id) VALUES(${owner},${requestId},${hash},${tripId})
      ON CONFLICT(owner,request_id) DO NOTHING RETURNING trip_id
    ) INSERT INTO records(collection,id,owner,payload,version,user_id)
      SELECT 'trips',${tripId},${owner},${JSON.stringify(trip)}::jsonb,1,${owner}::uuid FROM request
      UNION ALL SELECT 'jobs',${jobId},${owner},${JSON.stringify(job)}::jsonb,1,${owner}::uuid FROM request`);
    return (
      await this.query<{ input_hash: string; trip_id: string }>(sql`SELECT input_hash,trip_id
      FROM research_requests WHERE owner=${owner} AND request_id=${requestId}`)
    )[0];
  }
  async claim(jobId: string, owner: string) {
    const token = randomUUID();
    const rows = await this.query<{
      token: string;
    }>(sql`INSERT INTO job_leases(job_id,token,expires_at,available_at)
      SELECT id,${token},now()+interval '110 seconds',now() FROM records WHERE collection='jobs'
      AND id=${jobId} AND owner=${owner} AND (payload->>'status' IN ('queued','running','cancel_requested')
      OR (payload->>'status' IN ('done','failed','cancelled') AND EXISTS(
        SELECT 1 FROM records t WHERE t.collection='trips' AND t.id=records.payload->>'tripId'
        AND t.payload->'trip'->'research'->>'status' IN ('queued','researching','validating')
      )))
      ON CONFLICT(job_id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at
      WHERE job_leases.expires_at<=now() AND job_leases.available_at<=now() RETURNING token`);
    return rows[0]?.token ?? null;
  }
  async checkpoint(jobId: string, owner: string, token: string, job: unknown): Promise<boolean> {
    return (
      (
        await this
          .query(sql`UPDATE records r SET payload=CASE WHEN r.payload->>'status'='cancel_requested'
      AND ${JSON.stringify(job)}::jsonb->>'status' NOT IN ('cancelled','failed')
      THEN jsonb_set(${JSON.stringify(job)}::jsonb,'{status}','"cancel_requested"'::jsonb)
      ELSE ${JSON.stringify(job)}::jsonb END,updated_at=now()
      WHERE r.collection='jobs' AND r.id=${jobId} AND r.owner=${owner}
      AND EXISTS(SELECT 1 FROM job_leases l WHERE l.job_id=r.id AND l.token=${token} AND l.expires_at>now()) RETURNING id`)
      ).length === 1
    );
  }
  async release(jobId: string, token: string, delaySeconds = 0) {
    await this
      .query(sql`UPDATE job_leases SET expires_at=now(),available_at=now()+${delaySeconds}*interval '1 second'
      WHERE job_id=${jobId} AND token=${token}`);
  }
  async publishJob(
    jobId: string,
    owner: string,
    token: string,
    expected: number,
    record: { trip: { id: string; version: number; research?: { status: string } } },
  ) {
    return (
      (
        await this
          .query(sql`UPDATE records SET payload=${JSON.stringify(record)}::jsonb,version=${record.trip.version},updated_at=now()
      WHERE collection='trips' AND id=${record.trip.id} AND owner=${owner} AND version=${expected}
      AND EXISTS(SELECT 1 FROM job_leases WHERE job_id=${jobId} AND token=${token} AND expires_at>now())
      AND (${record.trip.research?.status === 'cancelled'} OR NOT EXISTS(SELECT 1 FROM records j
        WHERE j.collection='jobs' AND j.id=${jobId} AND j.payload->>'status'='cancel_requested')) RETURNING id`)
      ).length === 1
    );
  }
  async cancel(jobId: string, owner: string) {
    await this
      .query(sql`UPDATE records SET payload=jsonb_set(payload,'{status}','"cancel_requested"'::jsonb)
      WHERE collection='jobs' AND id=${jobId} AND owner=${owner}
      AND payload->>'status' IN ('queued','running')`);
  }
  async cleanup() {
    const { cleanupSocial } = await import('./social.ts');
    await cleanupSocial();
    const result = await this.query(sql`WITH expired AS (
      DELETE FROM records WHERE collection='trips' AND payload->>'saved'='false'
      AND (payload->>'expiresAt')::bigint <= (extract(epoch FROM now())*1000)::bigint RETURNING id
    ), jobs AS (
      DELETE FROM records WHERE collection='jobs' AND payload->>'tripId' IN (SELECT id FROM expired) RETURNING id
    ), leases AS (DELETE FROM job_leases WHERE job_id IN (SELECT id FROM jobs)),
    requests AS (DELETE FROM research_requests WHERE trip_id IN (SELECT id FROM expired)) SELECT id FROM expired`);
    await this.query(sql`DELETE FROM sessions WHERE expires_at<=now()`);
    await this.query(
      sql`DELETE FROM email_codes WHERE expires_at<=now() OR consumed_at IS NOT NULL`,
    );
    await this.query(sql`DELETE FROM bot_tokens WHERE created_at<now()-interval '15 minutes'`);
    await this.query(sql`DELETE FROM rate_events WHERE occurred_at<now()-interval '24 hours'`);
    await this.query(sql`DELETE FROM provider_spend WHERE created_at<now()-interval '24 hours'`);
    await this.query(
      sql`DELETE FROM interpretation_cache WHERE saved=false AND updated_at<now()-interval '24 hours'`,
    );
    await this.query(
      sql`DELETE FROM research_usage WHERE created_at<now()-interval '24 hours' AND NOT EXISTS(SELECT 1 FROM records t WHERE t.collection='trips' AND t.payload->>'saved'='true' AND t.payload->'trip'->'research'->>'jobId'=research_usage.run_id)`,
    );
    await this.query(
      sql`DELETE FROM rate_locks WHERE touched_at<now()-interval '24 hours' AND NOT EXISTS(SELECT 1 FROM rate_events e WHERE e.scope=rate_locks.scope)`,
    );
    await this.query(
      sql`DELETE FROM records WHERE collection IN ('interpretations','cache') AND updated_at<now()-interval '24 hours'`,
    );
    return result.length;
  }
}
export const store = new Store();
export const id = () => randomUUID();
export const now = () => new Date().toISOString();
