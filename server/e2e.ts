// Deferred, explicitly metered Kyoto-only journeys. Never runs as part of build.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { defaultInput, defaultStyle, type Trip } from '../src/lib/planner.ts';
if (!process.argv.includes('--metered'))
  throw new Error('Explicit --metered is required. This script generates real paid research.');
const base = process.env.TEST_APP_URL || 'http://127.0.0.1:5173';
const start = process.env.TEST_START_DATE || '';
if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start <= new Date().toISOString().slice(0, 10))
  throw new Error('Set TEST_START_DATE to an exact future YYYY-MM-DD date.');
const tokens = (process.env.TEST_TURNSTILE_TOKENS || '').split(',').filter(Boolean);
if (tokens.length < 3)
  throw new Error(
    'Provide three fresh, single-use TEST_TURNSTILE_TOKENS from the configured frontend. No bot bypass is used.',
  );
const date = (n: number) =>
  new Date(Date.parse(start + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
type Context = { cookie: string };
async function call(ctx: Context, path: string, method = 'GET', data?: unknown) {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: {
      Cookie: ctx.cookie,
      Origin: new URL(base).origin,
      'Content-Type': 'application/json',
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  const cookie = response.headers.get('set-cookie');
  if (cookie) ctx.cookie = cookie.split(';')[0];
  return {
    status: response.status,
    body: (await response.json()) as {
      trip?: Trip;
      configured?: boolean;
      error?: string;
      code?: string;
    },
  };
}
const cases = [
  {
    name: 'Kyoto exact dates',
    input: {
      ...defaultInput,
      destination: 'Kyoto, Japan',
      budget: '100000',
      currency: 'JPY',
      dateMode: 'exact' as const,
      startDate: start,
      endDate: date(2),
      duration: 3,
    },
  },
  {
    name: 'Kyoto flexible dates',
    input: {
      ...defaultInput,
      destination: 'Kyoto, Japan',
      budget: '100000',
      currency: 'JPY',
      dateMode: 'flexible' as const,
      duration: 3,
    },
  },
  {
    name: 'Kyoto family and partial days',
    input: {
      ...defaultInput,
      destination: 'Kyoto, Japan',
      budget: '200000',
      currency: 'JPY',
      dateMode: 'exact' as const,
      startDate: start,
      endDate: date(3),
      duration: 4,
      party: 'Family',
      travelers: 4,
      adults: 2,
      children: 2,
      rooms: 2,
      arrivalTime: '16:00',
      departureTime: '11:00',
      fixedCommitments: [
        {
          id: crypto.randomUUID(),
          title: 'Already arranged visit',
          day: 2,
          startTime: '10:00',
          endTime: '12:00',
        },
      ],
    },
  },
];
const reports: unknown[] = [],
  active: { ctx: Context; tripId: string }[] = [];
try {
  // Start promptly while the three real bot tokens are fresh; each journey owns a separate browser identity.
  for (let i = 0; i < cases.length; i++) {
    const ctx = { cookie: '' };
    assert.equal((await call(ctx, '/status')).body.configured, true);
    const created = await call(ctx, '/trips', 'POST', {
      input: cases[i].input,
      style: { ...defaultStyle, interests: ['Culture', 'Nature'] },
      requestId: crypto.randomUUID(),
      turnstileToken: tokens[i],
    });
    assert.equal(created.status, 202, created.body.error || 'Trip creation failed.');
    active.push({ ctx, tripId: created.body.trip!.id });
  }
  for (let i = 0; i < active.length; i++) {
    const { ctx, tripId } = active[i];
    let trip: Trip | undefined;
    const deadline = Date.now() + 15 * 60000;
    while (Date.now() < deadline) {
      trip = (await call(ctx, '/trips/' + tripId)).body.trip;
      assert.ok(trip);
      if (!['queued', 'researching', 'validating'].includes(trip.research?.status || '')) break;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    assert.ok(trip?.research);
    assert.ok(
      !['queued', 'researching', 'validating'].includes(trip.research.status),
      'Job did not finish within its test deadline.',
    );
    assert.ok(trip.research.evidence.length > 0, 'No real source evidence was collected.');
    for (const candidate of trip.research.candidates)
      for (const id of candidate.evidenceIds)
        assert.ok(trip.research.evidence.some((e) => e.id === id));
    const stale = await call(ctx, '/trips/' + tripId, 'PATCH', {
      action: 'quiet',
      day: 0,
      version: 0,
    });
    assert.equal(stale.status, 409);
    const fixed = trip.days.flat().filter((item) => item.fixed);
    for (const item of fixed) assert.equal(item.locked, true);
    const picked = trip.days[0].find((item) => item.candidateId && !item.fixed);
    if (picked) {
      const locked = await call(ctx, '/trips/' + tripId, 'PATCH', {
        action: 'lock',
        day: 0,
        itemId: picked.id,
        locked: true,
        version: trip.version,
      });
      assert.equal(locked.status, 200);
      trip = locked.body.trip!;
      const optimized = await call(ctx, '/trips/' + tripId, 'PATCH', {
        action: 'optimize',
        version: trip.version,
      });
      assert.equal(optimized.status, 200);
      assert.ok(
        optimized.body.trip!.days.flat().some((item) => item.id === picked.id && item.locked),
      );
      trip = optimized.body.trip!;
    }
    reports.push({
      case: cases[i].name,
      status: trip.research!.status,
      sources: trip.research!.evidence.length,
      candidates: trip.research!.candidates.length,
      gaps: trip.research!.gaps,
      live: true,
    });
  }
} finally {
  if (!process.argv.includes('--keep'))
    for (const { ctx, tripId } of active)
      await call(ctx, '/trips/' + tripId, 'DELETE', {}).catch(() => {});
}
await mkdir('artifacts', { recursive: true });
await writeFile(
  'artifacts/e2e-report.json',
  JSON.stringify({ executedAt: new Date().toISOString(), live: true, cases: reports }, null, 2),
);
console.log(
  JSON.stringify({ live: true, journeys: reports.length, report: 'artifacts/e2e-report.json' }),
);
