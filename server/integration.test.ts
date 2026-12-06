import { ensureOwner } from './test-support.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
process.env.TAVILY_API_KEY = 'fixture-only';
process.env.OPENAI_API_KEY = 'fixture-only';
process.env.OPENAI_MODEL_FAST = 'fixture-fast';
process.env.OPENAI_MODEL_MAIN = 'fixture-main';
process.env.COOKIE_SECRET = 'test-only-cookie-secret-with-at-least-32-characters';
const { testDatabase } = await import('./test-support.ts');
const fixture = await testDatabase(true);
const { store } = await import('./store.ts');
const { api } = await import('./api.ts');
const { safeUrl, privateAddress } = await import('./security.ts');
const { schedule, eligible, candidateCost, replaceItem } = await import('./planning.ts');
const testOwner = crypto.randomUUID(),
  httpOwner = crypto.randomUUID();
const { createTrip: rawCreateTrip } = await import('./jobs.ts');
const createTrip: typeof rawCreateTrip = async (...args) => {
  await ensureOwner(args[2]);
  return rawCreateTrip(...args);
};

const { defaultInput, defaultStyle, buildDraft } = await import('../src/lib/planner.ts');
type Candidate = import('../src/lib/research.ts').Candidate;
const candidate = (overrides: Partial<Candidate> = {}): Candidate => ({
  id: crypto.randomUUID(),
  name: 'Temple garden',
  category: 'attraction',
  description: 'A quiet historic garden',
  url: `https://example.com/garden/${crypto.randomUUID()}`,
  evidenceIds: ['source'],
  durationMinutes: 60,
  walkingMinutes: 10,
  stepFree: true,
  diets: [],
  location: 'Kyoto, Japan',
  opensAt: '09:00',
  closesAt: '18:00',
  date: null,
  price: {
    amount: 500,
    currency: 'INR',
    unit: 'person',
    status: 'observed_generic',
    taxesIncluded: null,
  },
  gaps: [],
  source: 'Agent',
  ...overrides,
});
after(() => fixture.close());
test('unsafe schemes, credentials, and private networks are rejected', () => {
  for (const url of [
    'file:///etc/passwd',
    'http://127.0.0.1',
    'http://2130706433',
    'http://169.254.169.254',
    'http://[::1]',
    'http://user:pass@example.com',
    'http://example.com:5432',
  ])
    assert.equal(safeUrl(url), null, url);
  assert.equal(
    safeUrl('https://www.japan-guide.com/e/e2158.html'),
    'https://www.japan-guide.com/e/e2158.html',
  );
  assert.equal(privateAddress('100.64.1.1'), true);
  assert.equal(privateAddress('172.31.1.2'), true);
  assert.equal(privateAddress('8.8.8.8'), false);
});
test('database ownership and optimistic versions prevent cross-session access and lost edits', async () => {
  const isolated = await testDatabase();
  const db = isolated.store;
  await db.put('trips', 't', 'alice', { value: 1 }, 1);
  assert.equal(await db.get('trips', 't', 'bob'), null);
  assert.equal(await db.compareAndSet('trips', 't', 'bob', 1, { value: 2 }), false);
  assert.equal(await db.compareAndSet('trips', 't', 'alice', 1, { value: 2 }), true);
  assert.equal(await db.compareAndSet('trips', 't', 'alice', 1, { value: 3 }), false);
  assert.deepEqual(await db.get('trips', 't', 'alice'), { value: 2 });
  await isolated.close();
});
test('duplicate submissions create one durable trip and do not store a reusable profile', async () => {
  const requestId = crypto.randomUUID();
  const input = { ...defaultInput, destination: 'Kyoto, Japan', budget: '50000' };
  const first = await createTrip(input, defaultStyle, testOwner, requestId);
  const second = await createTrip(input, defaultStyle, testOwner, requestId);
  assert.equal(first.id, second.id);
  assert.equal((await store.list('jobs', testOwner)).length, 1);
  assert.equal((await store.list('profiles', testOwner)).length, 0);
  await assert.rejects(
    async () => await createTrip({ ...input, budget: '70000' }, defaultStyle, testOwner, requestId),
    /different trip details/,
  );
});
test('hard diet and walking constraints reject unverified or conflicting candidates', () => {
  assert.equal(
    eligible(candidate({ category: 'food', diets: [] }), { ...defaultStyle, food: 'Vegetarian' }),
    false,
  );
  assert.equal(
    eligible(candidate({ category: 'food', diets: ['Vegetarian'] }), {
      ...defaultStyle,
      food: 'Vegetarian',
    }),
    true,
  );
  assert.equal(
    eligible(candidate({ walkingMinutes: null }), { ...defaultStyle, walking: 'Minimal walking' }),
    false,
  );
  assert.equal(
    eligible(candidate({ walkingMinutes: 70 }), { ...defaultStyle, walking: 'Easy walks' }),
    false,
  );
  assert.equal(
    eligible(candidate(), { ...defaultStyle, restrictions: 'Severe peanut allergy' }),
    false,
  );
});
test('room/night, group, and person cost units stay distinct and unknown stays unknown', () => {
  const trip = buildDraft(
    {
      ...defaultInput,
      destination: 'Kyoto',
      dateMode: 'flexible',
      duration: 3,
      travelers: 4,
      rooms: 2,
    },
    defaultStyle,
  );
  assert.equal(candidateCost(candidate(), trip), 2000);
  assert.equal(
    candidateCost(
      candidate({
        price: {
          amount: 1000,
          currency: 'INR',
          unit: 'room_night',
          status: 'observed_generic',
          taxesIncluded: null,
        },
      }),
      trip,
    ),
    4000,
  );
  assert.equal(
    candidateCost(
      candidate({
        price: {
          amount: null,
          currency: 'INR',
          unit: 'person',
          status: 'unknown',
          taxesIncluded: null,
        },
      }),
      trip,
    ),
    null,
  );
  assert.equal(
    candidateCost(
      candidate({
        price: {
          amount: 10,
          currency: 'USD',
          unit: 'person',
          status: 'observed_generic',
          taxesIncluded: null,
        },
      }),
      trip,
    ),
    null,
  );
});
test('scheduling respects closed weekdays, date-specific events, costs, and no-repeat visits', () => {
  const trip = buildDraft(
    {
      ...defaultInput,
      destination: 'Kyoto',
      dateMode: 'exact',
      startDate: '2030-01-07',
      endDate: '2030-01-08',
      budget: '1000',
    },
    defaultStyle,
  );
  const closed = candidate({ name: 'Closed on Monday', evidenceIds: ['closed'] });
  const expensive = candidate({
    name: 'Over budget',
    price: {
      amount: 5000,
      currency: 'INR',
      unit: 'person',
      status: 'observed_generic',
      taxesIncluded: null,
    },
  });
  const event = candidate({
    category: 'event',
    name: 'Wrong date event',
    date: '2030-01-09',
    opensAt: '10:00',
  });
  const valid = candidate({ name: 'Open garden' });
  const plan = schedule(
    trip,
    [closed, expensive, event, valid],
    [
      {
        id: 'closed',
        title: 'Hours',
        url: 'https://example.com',
        excerpt: 'Closed on Monday',
        retrievedAt: new Date().toISOString(),
        category: 'attraction',
        source: 'Fetch',
      },
    ],
  );
  assert.equal(
    plan.days[0].some((x) => x.candidateId === closed.id),
    false,
  );
  assert.equal(
    plan.days.flat().some((x) => x.candidateId === event.id || x.candidateId === expensive.id),
    false,
  );
  assert.equal(plan.days.flat().filter((x) => x.candidateId === valid.id).length, 1);
});
test('replanning preserves locks and rejects swaps that exceed the known budget', () => {
  const trip = buildDraft(
    { ...defaultInput, destination: 'Kyoto', budget: '1000', duration: 1 },
    defaultStyle,
  );
  const selected = candidate();
  trip.days[0][0] = {
    ...trip.days[0][0],
    candidateId: selected.id,
    locked: true,
    cost: 500,
    endTime: '12:00',
  };
  trip.research = {
    jobId: 'j',
    status: 'partial',
    phase: 'done',
    events: [],
    evidence: [],
    candidates: [
      selected,
      candidate({
        price: {
          amount: 5000,
          currency: 'INR',
          unit: 'person',
          status: 'observed_generic',
          taxesIncluded: null,
        },
      }),
    ],
    gaps: [],
    updatedAt: new Date().toISOString(),
  };
  assert.equal(replaceItem(trip, 0, trip.days[0][0].id), null);
  trip.days[0][0].locked = false;
  assert.equal(replaceItem(trip, 0, trip.days[0][0].id), null);
});
test('arrival and departure buffers prevent activities outside partial-day windows', () => {
  const trip = buildDraft(
    {
      ...defaultInput,
      destination: 'Kyoto',
      dateMode: 'exact',
      startDate: '2030-01-07',
      endDate: '2030-01-08',
      arrivalTime: '15:00',
      departureTime: '10:00',
      budget: '50000',
    },
    defaultStyle,
  );
  const plan = schedule(trip, [candidate()], []);
  assert.ok(plan.days[0].every((item) => item.time >= '16:30'));
  assert.ok(plan.days[1].every((item) => !item.candidateId));
  assert.equal(plan.days[1][0].time, '10:00');
  const packed = schedule(
    buildDraft(
      { ...defaultInput, destination: 'Kyoto', duration: 1, budget: '50000' },
      { ...defaultStyle, pace: 'Packed' },
    ),
    [],
    [],
  );
  assert.ok(packed.days[0].some((item) => item.time === '19:00'));
});
test('HTTP session isolation, CSRF, validation, save, and stale-edit behavior', async () => {
  const server = createServer(api);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const status = await fetch(base + '/api/status');
    const cookie = status.headers.get('set-cookie')!.split(';')[0];
    assert.match(status.headers.get('set-cookie')!, /HttpOnly/);
    const trip = await createTrip(
      { ...defaultInput, destination: 'Kyoto, Japan', budget: '50000' },
      defaultStyle,
      httpOwner,
      crypto.randomUUID(),
    );
    const foreign = await fetch(base + `/api/trips/${trip.id}`, { headers: { Cookie: cookie } });
    assert.equal(foreign.status, 404);
    const blocked = await fetch(base + '/api/trips', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        Origin: 'https://attacker.example',
      },
      body: '{}',
    });
    assert.equal(blocked.status, 403);
    const malformed = await fetch(base + '/api/trips', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(malformed.status, 400);
    const recovered = (await (
      await fetch(base + '/api/profile', { headers: { Cookie: cookie } })
    ).json()) as { profile: { id: string } };
    const owner = recovered.profile.id;
    const owned = await createTrip(
      { ...defaultInput, destination: 'Kyoto, Japan', budget: '50000' },
      defaultStyle,
      owner,
      crypto.randomUUID(),
    );
    const save = await fetch(base + `/api/trips/${owned.id}`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save', version: owned.version }),
    });
    assert.equal(save.status, 200);
    const savedResult = (await save.json()) as { trip: import('../src/lib/planner.ts').Trip };
    owned.version = savedResult.trip.version;
    const list = (await (
      await fetch(base + '/api/trips', { headers: { Cookie: cookie } })
    ).json()) as {
      trips: unknown[];
    };
    assert.equal(list.trips.length, 1);
    const stale = await fetch(base + `/api/trips/${owned.id}`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'quiet', version: 0, day: 0 }),
    });
    assert.equal(stale.status, 409);
    const record = (await store.get<import('./jobs.ts').TripRecord>('trips', owned.id, owner))!;
    const picked = candidate({ name: 'Booked Historic Shrine' });
    const alternative = candidate({
      name: 'Botanical Garden',
      description: 'Nature and a peaceful botanical forest garden.',
    });
    record.trip.research!.status = 'partial';
    record.trip.research!.candidates = [picked, alternative];
    record.trip.days[0][0] = {
      ...record.trip.days[0][0],
      candidateId: picked.id,
      title: picked.name,
      time: '09:30',
      endTime: '10:30',
      locked: true,
    };
    await store.put('trips', owned.id, owner, record, owned.version);
    const optimize = await fetch(base + `/api/trips/${owned.id}`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'optimize', version: owned.version }),
    });
    assert.equal(optimize.status, 200);
    const improved = (await optimize.json()) as {
      trip: import('../src/lib/planner.ts').Trip;
    };
    assert.equal(improved.trip.version, owned.version + 1);
    assert.equal(improved.trip.research?.ranking?.version, 'hybrid-v1');
    assert.deepEqual(
      improved.trip.days[0].find((item) => item.candidateId === picked.id),
      record.trip.days[0][0],
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
test('guide, list, and calendar pages stay evidence instead of becoming activities', async () => {
  const { broadPage } = await import('./jobs.ts');
  for (const name of [
    'Kyoto Cultural Exploration: The Ultimate Guide',
    'JAPAN WITH KIDS Travel Planning',
    'Local’s Guide to the LX Factory, Lisbon’s Creative Hub',
    'Bali March Calendar: A Cultural Journey',
    'THE 15 BEST Things to Do in Lisbon (2026)',
    'Jaipur sightseeing: places to visit',
    '3-day Kyoto itinerary',
    'How Much Money Do I Need For Kyoto? - Inside Kyoto',
    'Is Bali worth visiting in the rainy season?',
    'Jaipur on a budget',
  ])
    assert.equal(broadPage(name), true, name);
  for (const name of [
    'Fushimi Inari Shrine - Kyoto Travel - japan-guide.com',
    'Kiyomizudera',
    'City Palace Museum Jaipur',
    'Jaigarh Heritage Festival',
    'Time Out Market Lisboa',
  ])
    assert.equal(broadPage(name), false, name);
});
