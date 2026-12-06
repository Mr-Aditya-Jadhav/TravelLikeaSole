import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ServerResponse, type IncomingMessage } from 'node:http';
import { sql } from 'drizzle-orm';
import { testDatabase } from './test-support.ts';
import { styleSchema } from './schemas.ts';
import { defaultStyle, defaultInput } from '../src/lib/planner.ts';
process.env.COOKIE_SECRET = 'fixture-cookie-secret-at-least-32-characters';
process.env.TURNSTILE_SECRET_KEY = 'fixture-bot-secret';
for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM'])
  process.env[key] = 'fixture-only';
process.env.SMTP_PORT = '587';
const fixture = await testDatabase(true),
  store = fixture.store;
const {
  newIdentity,
  findIdentity,
  profile,
  saveProfile,
  requestEmail,
  confirmEmail,
  deleteMyData,
} = await import('./users.ts');
const { generationLimit, opaque } = await import('./rate-limits.ts');
const { emailAdapter } = await import('./email.ts');
const { verifyTurnstile, turnstileAdapter } = await import('./turnstile.ts');
after(() => fixture.close());
const preferences = styleSchema.parse(defaultStyle);
const response = () => new ServerResponse({ method: 'GET' } as IncomingMessage);
const request = { headers: {} } as IncomingMessage;
const saved = async () => {
  const identity = await newIdentity(response());
  await saveProfile(identity.userId, { name: 'Traveler', preferences, consent: true, version: 1 });
  return identity;
};
test('first visit stores only a UUID identity until explicit profile consent', async () => {
  const identity = await newIdentity(response()),
    p = await profile(identity.userId);
  assert.equal(p.name, null);
  assert.equal(p.email, null);
  assert.equal(p.preferences, null);
  assert.equal((await findIdentity(identity.hash))?.userId, identity.userId);
  await saveProfile(identity.userId, {
    name: 'Chosen name',
    preferences,
    consent: true,
    version: 1,
  });
  await assert.rejects(
    saveProfile(identity.userId, { name: 'Stale', preferences, consent: true, version: 1 }),
    /changed/,
  );
});
test('generation caps are rolling, atomic and idempotent per request', async () => {
  const identity = await newIdentity(response()),
    first = crypto.randomUUID();
  await generationLimit(identity.userId, null, first, request);
  await generationLimit(identity.userId, null, first, request);
  const concurrent = await Promise.allSettled(
    Array.from({ length: 3 }, () =>
      generationLimit(identity.userId, null, crypto.randomUUID(), request),
    ),
  );
  assert.equal(concurrent.filter((r) => r.status === 'fulfilled').length, 1);
  const rejected = concurrent.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.equal(rejected.reason.status, 429);
  assert.ok(rejected.reason.retryAfter > 0);
  await store.query(
    sql`UPDATE rate_events SET occurred_at=now()-interval '24 hours'-interval '1 second' WHERE scope=${'generation:user:' + opaque(identity.userId)}`,
  );
  await generationLimit(identity.userId, null, crypto.randomUUID(), request);
});
test('email codes are hashed, session-bound, one-time and preserve quotas on recovery', async () => {
  const original = emailAdapter.sendCode;
  let delivered = '';
  emailAdapter.sendCode = async (_to, code) => {
    delivered = code;
  };
  try {
    const identity = await saved(),
      mail = crypto.randomUUID() + '@example.com',
      deferred: Promise<unknown>[] = [];
    const challenge = await requestEmail(identity, { email: mail, purpose: 'link' }, (p) =>
      deferred.push(p),
    );
    await Promise.all(deferred);
    const stored = (
      await store.query<{ code_hash: string }>(
        sql`SELECT code_hash FROM email_codes WHERE id=${challenge.challengeId}::uuid`,
      )
    )[0];
    assert.notEqual(stored.code_hash, delivered);
    assert.equal(stored.code_hash, opaque(challenge.challengeId + ':' + delivered));
    const foreign = await newIdentity(response());
    await assert.rejects(
      confirmEmail(
        foreign,
        { email: mail, challengeId: challenge.challengeId, code: delivered },
        response(),
      ),
      /invalid or expired/,
    );
    await generationLimit(identity.userId, null, crypto.randomUUID(), request);
    const linked = await confirmEmail(
      identity,
      { email: mail, challengeId: challenge.challengeId, code: delivered },
      response(),
    );
    assert.equal(linked.email, mail);
    assert.equal(await findIdentity(identity.hash), null);
    await assert.rejects(
      confirmEmail(
        identity,
        { email: mail, challengeId: challenge.challengeId, code: delivered },
        response(),
      ),
      /invalid or expired/,
    );
    await generationLimit(foreign.userId, null, crypto.randomUUID(), request);
    const recovery = await requestEmail(foreign, { email: mail, purpose: 'recover' }, (p) =>
      deferred.push(p),
    );
    await Promise.all(deferred);
    await confirmEmail(
      foreign,
      { email: mail, challengeId: recovery.challengeId, code: delivered },
      response(),
    );
    await assert.rejects(
      generationLimit(linked.id, mail, crypto.randomUUID(), request),
      (error) => (error as { status: number }).status === 429,
    );
  } finally {
    emailAdapter.sendCode = original;
  }
});
test('code expiry and attempt limits reject a correct code after exhaustion', async () => {
  const original = emailAdapter.sendCode;
  let code = '';
  emailAdapter.sendCode = async (_to, value) => {
    code = value;
  };
  try {
    const identity = await saved(),
      deferred: Promise<unknown>[] = [],
      email = crypto.randomUUID() + '@example.com';
    const challenge = await requestEmail(identity, { email, purpose: 'link' }, (p) =>
      deferred.push(p),
    );
    await Promise.all(deferred);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      await assert.rejects(
        confirmEmail(
          identity,
          { email, challengeId: challenge.challengeId, code: wrong },
          response(),
        ),
        /invalid or expired/,
      );
    await assert.rejects(
      confirmEmail(identity, { email, challengeId: challenge.challengeId, code }, response()),
      /invalid or expired/,
    );
    const next = await requestEmail(identity, { email, purpose: 'link' }, (p) => deferred.push(p));
    await Promise.all(deferred);
    await store.query(
      sql`UPDATE email_codes SET expires_at=now()-interval '1 second' WHERE id=${next.challengeId}::uuid`,
    );
    await assert.rejects(
      confirmEmail(identity, { email, challengeId: next.challengeId, code }, response()),
      /invalid or expired/,
    );
  } finally {
    emailAdapter.sendCode = original;
  }
});
test('unknown email recovery returns the same envelope without sending or revealing a profile', async () => {
  const original = emailAdapter.sendCode;
  let count = 0;
  emailAdapter.sendCode = async () => {
    count++;
  };
  try {
    const identity = await newIdentity(response());
    const result = await requestEmail(
      identity,
      { email: crypto.randomUUID() + '@example.com', purpose: 'recover' },
      () => {},
    );
    assert.ok(result.challengeId);
    assert.match(result.message, /If an eligible/);
    assert.equal(count, 0);
  } finally {
    emailAdapter.sendCode = original;
  }
});
test('bot tokens cannot authorize two requests even if the provider accepts a replay', async () => {
  const original = turnstileAdapter.fetcher;
  turnstileAdapter.fetcher = async () =>
    new Response(
      JSON.stringify({ success: true, hostname: 'planner.example', action: 'generate' }),
    );
  try {
    const identity = await newIdentity(response()),
      id = crypto.randomUUID(),
      token = crypto.randomUUID();
    await verifyTurnstile(identity.userId, id, 'input', token, 'https://planner.example');
    await verifyTurnstile(identity.userId, id, 'input', token, 'https://planner.example');
    await assert.rejects(
      verifyTurnstile(
        identity.userId,
        crypto.randomUUID(),
        'input',
        token,
        'https://planner.example',
      ),
      /already used/,
    );
  } finally {
    turnstileAdapter.fetcher = original;
  }
});
test('delete-my-data invalidates sessions and removes profile and trips', async () => {
  const identity = await saved();
  const { createTrip } = await import('./jobs.ts');
  const trip = await createTrip(
    { ...defaultInput, destination: 'Kyoto', budget: '50000' },
    defaultStyle,
    identity.userId,
    crypto.randomUUID(),
  );
  await deleteMyData(identity, response(), () => {});
  assert.equal(await findIdentity(identity.hash), null);
  assert.equal(await store.get('trips', trip.id, identity.userId), null);
  assert.equal((await store.list('jobs', identity.userId)).length, 0);
  await assert.rejects(profile(identity.userId), /expired/);
});
