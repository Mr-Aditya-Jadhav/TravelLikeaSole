import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Tavily } from './providers/tavily.ts';
import { OpenAI, languageModel } from './providers/openai.ts';
import { webProvider } from './providers/tavily.ts';
import { groundCandidate, pageEvidence } from './grounding.ts';
import { researchResult } from './research-schema.ts';
import { newAgent, agentStep } from './agent.ts';
import { buildDraft, defaultInput, defaultStyle } from '../src/lib/planner.ts';
import { testDatabase, ensureOwner } from './test-support.ts';
import { interpret } from './profile.ts';
import type { WebPage, ModelOutput } from './providers/contracts.ts';
process.env.COOKIE_SECRET = 'fixture-cookie-secret-at-least-32-characters';
process.env.OPENAI_API_KEY = 'fixture-only';
process.env.OPENAI_MODEL_FAST = 'fixture-fast';
process.env.OPENAI_MODEL_MAIN = 'fixture-main';
const fixture = await testDatabase(true);
after(() => fixture.close());
const page: WebPage = {
  url: 'https://example.com/garden',
  title: 'Kyoto Garden',
  text: 'Kyoto Garden is in Kyoto, Japan. Admission JPY 500 per person. Open 09:00 to 17:00. Visit duration 60 minutes. Walking 10 minutes. Wheelchair accessible. Vegetarian menu options.',
  publishedAt: null,
  retrievedAt: '2030-01-01T00:00:00Z',
  sourceType: 'web',
  category: 'attraction',
};
const raw = () =>
  researchResult.parse({
    candidates: [
      {
        hikingDifficulty: null,
        amenities: [],
        name: 'Kyoto Garden',
        category: 'attraction',
        description: 'A garden',
        url: page.url,
        location: 'Kyoto, Japan',
        latitude: null,
        longitude: null,
        durationMinutes: 60,
        walkingMinutes: 10,
        stepFree: true,
        diets: [],
        opensAt: '09:00',
        closesAt: '17:00',
        date: null,
        amount: 500,
        currency: 'JPY',
        priceUnit: 'person',
        taxesIncluded: null,
        facts: [
          { field: 'name', sourceUrl: page.url, quote: 'Kyoto Garden' },
          { field: 'location', sourceUrl: page.url, quote: 'Kyoto, Japan' },
          { field: 'amount', sourceUrl: page.url, quote: 'JPY 500 per person' },
          { field: 'currency', sourceUrl: page.url, quote: 'JPY 500 per person' },
          { field: 'priceUnit', sourceUrl: page.url, quote: 'JPY 500 per person' },
          { field: 'opensAt', sourceUrl: page.url, quote: '09:00' },
          { field: 'closesAt', sourceUrl: page.url, quote: '17:00' },
          { field: 'durationMinutes', sourceUrl: page.url, quote: '60 minutes' },
          { field: 'walkingMinutes', sourceUrl: page.url, quote: 'Walking 10 minutes' },
          { field: 'stepFree', sourceUrl: page.url, quote: 'Wheelchair accessible' },
        ],
        gaps: [],
      },
    ],
    gaps: [],
  }).candidates[0];
const trip = () =>
  buildDraft({ ...defaultInput, destination: 'Kyoto, Japan', budget: '50000' }, defaultStyle);
const model = (text: string, calls: ModelOutput['calls'] = []): ModelOutput => ({
  id: 'fixture-response-' + crypto.randomUUID(),
  status: 'completed',
  text,
  calls,
  replay: [],
  refusal: false,
  usage: { inputTokens: 10, outputTokens: 10, credits: null },
});

test('Tavily news parameters, mixed Extract failure and timestamps match the documented REST contract', async () => {
  const calls: { url: string; body: any }[] = [];
  const client = new Tavily(
    'fixture',
    async (url, options) => {
      assert.equal((options?.headers as Record<string, string>).Authorization, 'Bearer fixture');
      calls.push({ url: String(url), body: JSON.parse(String(options?.body)) });
      return new Response(
        JSON.stringify(
          String(url).endsWith('/search')
            ? {
                results: [
                  {
                    title: 'Kyoto notice',
                    url: page.url,
                    content: 'Reported closure',
                    published_date: '2030-01-01',
                  },
                ],
                request_id: 'search-id',
                usage: { credits: 1 },
              }
            : {
                results: [{ url: page.url, raw_content: page.text }],
                failed_results: [{ url: 'https://example.com/blocked', error: 'captcha' }],
                request_id: 'extract-id',
              },
        ),
      );
    },
    async (url) => url,
    () => new Date('2030-01-02T00:00:00Z'),
  );
  const search = await client.search({ query: 'Kyoto advisories', topic: 'news', recencyDays: 7 });
  assert.equal(calls[0].body.topic, 'news');
  assert.equal(calls[0].body.filter_by_published_date, true);
  assert.equal('days' in calls[0].body, false);
  assert.ok(calls[0].body.start_date);
  assert.equal(calls[0].body.include_answer, false);
  const extraction = await client.extract([page.url], 'Hours and prices');
  assert.equal(extraction.results.length, 1);
  assert.equal(extraction.errors.length, 1);
  assert.ok(extraction.results[0].retrievedAt);
  assert.equal(search.results[0].sourceType, 'news');
});
test('OpenAI uses strict Responses output, stateless replay and bounded tokens without leaking errors', async () => {
  let body: any;
  const client = new OpenAI('fixture', async (_url, options) => {
    body = JSON.parse(String(options?.body));
    return new Response(
      JSON.stringify({
        id: 'r',
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }],
        usage: { input_tokens: 5, output_tokens: 3 },
      }),
    );
  });
  const result = await client.respond({
    model: 'fixture',
    instructions: 'Rules',
    input: [],
    schema: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
      additionalProperties: false,
    },
    schemaName: 'fixture',
    maxOutputTokens: 300,
  });
  assert.equal(body.store, false);
  assert.equal(body.text.format.strict, true);
  assert.equal(body.max_output_tokens, 300);
  assert.equal(result.usage.outputTokens, 3);
  const failed = new OpenAI(
    'fixture',
    async () => new Response('{"secret":"DO_NOT_RENDER"}', { status: 401 }),
  );
  await assert.rejects(
    failed.respond({
      model: 'fixture',
      instructions: '',
      input: [],
      schema: {},
      schemaName: 'fixture',
      maxOutputTokens: 200,
    }),
    (error) => !String(error).includes('DO_NOT_RENDER'),
  );
});
test('source matching gates every asserted value and leaves unsupported facts unknown', () => {
  const candidate = groundCandidate(raw(), [page], 'JPY')!;
  assert.equal(candidate.price.amount, 500);
  assert.equal(candidate.walkingMinutes, 10);
  assert.equal(candidate.fieldEvidence?.amount[0].evidenceId, pageEvidence(page).id);
  const forged = raw();
  forged.amount = 0;
  forged.date = '2030-01-01';
  forged.facts.push({ field: 'date', sourceUrl: page.url, quote: '2030-01-01' });
  const rejected = groundCandidate(forged, [page], 'JPY')!;
  assert.equal(rejected.price.amount, null);
  assert.equal(rejected.date, null);
  const unsupported = raw();
  unsupported.url = 'https://example.com/invented';
  assert.equal(groundCandidate(unsupported, [page], 'JPY'), null);
  assert.equal(
    groundCandidate(raw(), [{ ...page, title: 'Top 10 gardens: a Kyoto guide' }], 'JPY'),
    null,
  );
});
test('unusable completed results get exactly one fresh attempt and ambiguous calls are not duplicated', async () => {
  const previous = languageModel.respond;
  let calls = 0;
  languageModel.respond = async () => {
    calls++;
    return model('{"candidates":[],"gaps":[]}');
  };
  try {
    const owner = crypto.randomUUID();
    await ensureOwner(owner);
    let state = newAgent(trip(), [page], []);
    for (let i = 0; i < 10 && !state.done; i++)
      state = await agentStep(state, trip(), owner, 'fixture-run', async () => {});
    assert.equal(calls, 2);
    assert.equal(state.attempt, 1);
    assert.equal(state.done, true);
    const interrupted = newAgent(trip(), [], []);
    interrupted.inFlight = 'unconfirmed';
    await agentStep(interrupted, trip(), owner, 'fixture-run', async () => {});
    assert.equal(calls, 2);
    assert.equal(interrupted.done, true);
  } finally {
    languageModel.respond = previous;
  }
});
test('unapproved tool URLs are rejected before extraction and private URLs never reach a provider', async () => {
  const previous = webProvider.extract;
  let calls = 0;
  webProvider.extract = async () => {
    calls++;
    throw new Error('Unexpected call');
  };
  try {
    const owner = crypto.randomUUID();
    await ensureOwner(owner);
    const state = newAgent(trip(), [], []);
    state.pending = [
      {
        id: 'tool',
        name: 'fetch_page',
        arguments: JSON.stringify({
          url: 'http://127.0.0.1/',
          question: 'Read',
          category: 'attraction',
        }),
      },
    ];
    await agentStep(state, trip(), owner, 'fixture-run', async () => {});
    assert.equal(calls, 0);
    assert.match(JSON.stringify(state.input), /could not be read safely/);
  } finally {
    webProvider.extract = previous;
  }
});
test('profile interpretation is hash cached, deduplicated and cannot override explicit selections', async () => {
  const previous = languageModel.respond;
  let calls = 0;
  languageModel.respond = async () => {
    calls++;
    return model(
      JSON.stringify({
        summary: 'A contradictory invented profile',
        notes: [{ text: 'Uncertain text', kind: 'unclear', requiresConfirmation: false }],
      }),
    );
  };
  try {
    const owner = crypto.randomUUID();
    await ensureOwner(owner);
    const style = { ...defaultStyle, food: 'Vegetarian' };
    await Promise.all([interpret(style, owner), interpret(style, owner)]);
    const cached = await interpret(style, owner);
    assert.equal(calls, 1);
    assert.equal(cached.method, 'llm');
    assert.match(cached.summary, /Vegetarian/i);
    assert.equal(cached.notes[0].requiresConfirmation, true);
  } finally {
    languageModel.respond = previous;
  }
});
