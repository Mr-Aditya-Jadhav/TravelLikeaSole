import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { testDatabase, ensureOwner } from './test-support.ts';
import { defaultInput, defaultStyle } from '../src/lib/planner.ts';

const fixture = await testDatabase(true);
const { store } = fixture;
const { createTrip: rawCreateTrip, advanceJob } = await import('./jobs.ts');
const createTrip: typeof rawCreateTrip = async (...args) => {
  await ensureOwner(args[2]);
  return rawCreateTrip(...args);
};
type Job = import('./jobs.ts').ResearchJob;
type Record = import('./jobs.ts').TripRecord;
after(() => fixture.close());
const input = { ...defaultInput, destination: 'Kyoto, Japan', budget: '50000' };

test('concurrent submission keys create exactly one trip and one job', async () => {
  const request = crypto.randomUUID(),
    owner = crypto.randomUUID();
  const trips = await Promise.all(
    Array.from({ length: 4 }, () => createTrip(input, defaultStyle, owner, request)),
  );
  assert.equal(new Set(trips.map((t) => t.id)).size, 1);
  assert.equal((await store.list('trips', owner)).length, 1);
  assert.equal((await store.list('jobs', owner)).length, 1);
  await assert.rejects(
    createTrip({ ...input, budget: '70000' }, defaultStyle, owner, request),
    /different trip details/,
  );
});
test('expired lease holders cannot checkpoint or publish after a new worker claims', async () => {
  const owner = crypto.randomUUID(),
    trip = await createTrip(input, defaultStyle, owner, crypto.randomUUID());
  const job = (await store.get<Job>('jobs', trip.research!.jobId, owner))!;
  const first = await store.claim(job.id, owner);
  assert.ok(first);
  assert.equal(await store.claim(job.id, owner), null);
  await store.query(
    sql`UPDATE job_leases SET expires_at=now()-interval '1 second' WHERE job_id=${job.id}`,
  );
  const second = await store.claim(job.id, owner);
  assert.ok(second);
  assert.notEqual(first, second);
  assert.equal(await store.checkpoint(job.id, owner, first, job), false);
  const record = (await store.get<Record>('trips', trip.id, owner))!;
  record.trip.version++;
  assert.equal(await store.publishJob(job.id, owner, first, trip.version, record), false);
  assert.equal(await store.checkpoint(job.id, owner, second, job), true);
  await store.release(job.id, second);
});
test('a terminal checkpoint interrupted before publication reconnects without another provider call', async () => {
  const owner = crypto.randomUUID(),
    trip = await createTrip(input, defaultStyle, owner, crypto.randomUUID());
  const job = (await store.get<Job>('jobs', trip.research!.jobId, owner))!;
  job.status = 'done';
  job.agentDone = true;
  job.searchIndex = 5;
  job.documents = [];
  await store.put('jobs', job.id, owner, job);
  const saved = (await store.get<Record>('trips', trip.id, owner))!;
  saved.saved = true;
  saved.trip.saved = true;
  saved.trip.version++;
  assert.equal(await store.compareAndSet('trips', trip.id, owner, trip.version, saved), true);
  const result = await advanceJob(job.id, owner);
  assert.equal(result.pending, false);
  const updated = (await store.get<Record>('trips', trip.id, owner))!;
  assert.equal(updated.saved, true);
  assert.equal(updated.trip.research!.status, 'partial');
  assert.ok(updated.trip.version > saved.trip.version);
  assert.equal(await store.compareAndSet('trips', trip.id, owner, trip.version, saved), false);
});
test('cleanup removes expired unsaved data and leaves saved trips intact', async () => {
  const owner = crypto.randomUUID(),
    expired = await createTrip(input, defaultStyle, owner, crypto.randomUUID());
  const kept = await createTrip(input, defaultStyle, owner, crypto.randomUUID());
  for (const trip of [expired, kept]) {
    const record = (await store.get<Record>('trips', trip.id, owner))!;
    record.expiresAt = Date.now() - 1;
    record.saved = trip.id === kept.id;
    await store.put('trips', trip.id, owner, record, trip.version);
  }
  await store.cleanup();
  assert.equal(await store.get('trips', expired.id, owner), null);
  assert.equal(await store.get('jobs', expired.research!.jobId, owner), null);
  assert.ok(await store.get('trips', kept.id, owner));
});
