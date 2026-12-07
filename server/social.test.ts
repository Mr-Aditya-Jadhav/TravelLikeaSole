import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { ApifyClient } from 'apify-client';
import { ApifySocial } from './providers/apify.ts';
import { socialSources } from './social-sources.ts';
import { normalizePosts } from './social.ts';
import { fetchSocialImage, socialImage, socialInterpret } from './social-media.ts';
import { languageModel } from './providers/openai.ts';
import { testDatabase, ensureOwner } from './test-support.ts';
const fixture = await testDatabase(true);
after(() => fixture.close());
const source = socialSources[0],
  now = new Date().toISOString();
test('organization-only normalization drops personal posts/reels, mentions and later carousel images', () => {
  const post = {
    id: 'fixture',
    url: 'https://www.instagram.com/p/FIXTURE/',
    ownerUsername: 'visit_kyoto',
    type: 'Sidecar',
    caption: 'A public venue @unrelated_person',
    timestamp: now,
    childPosts: Array.from({ length: 5 }, (_, i) => ({
      type: 'Image',
      displayUrl: 'https://cdninstagram.com/' + i + '.jpg',
    })),
  };
  const rows = normalizePosts(
    [
      post,
      { ...post, ownerUsername: 'individual' },
      { ...post, url: 'https://www.instagram.com/reel/FIXTURE/' },
    ],
    source,
    'instagram',
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].images.length, 3);
  assert.equal(rows[0].caption.includes('@unrelated_person'), false);
  assert.equal(
    normalizePosts([{ ...post, url: 'https://attacker.example/p/FIXTURE/' }], source, 'instagram')
      .length,
    0,
  );
});
test('Facebook sources require a known organization page and do not accept personal profiles', () => {
  const post = {
    id: 'fixture',
    url: 'https://www.facebook.com/kyokanko/posts/123',
    pageName: 'kyokanko',
    text: 'Event',
    time: now,
    media: [{ photo_image: { uri: 'https://example.fbcdn.net/a.jpg' } }],
  };
  assert.equal(normalizePosts([post], source, 'facebook').length, 1);
  assert.equal(
    normalizePosts(
      [{ ...post, url: 'https://www.facebook.com/people/Individual/123' }],
      source,
      'facebook',
    ).length,
    0,
  );
});
test('actor starts are asynchronous, capped and never blindly retried', async () => {
  process.env.APIFY_INSTAGRAM_ACTOR = 'apify/instagram-scraper';
  let calls = 0;
  const fake = {
    actor: () => ({
      start: async (input: Record<string, unknown>, options: Record<string, unknown>) => {
        calls++;
        assert.equal(input.resultsType, 'posts');
        assert.equal(input.resultsLimit, 15);
        assert.equal(options.waitForFinish, 0);
        assert.equal(options.runTimeoutSecs, 120);
        assert.ok(Number(options.maxTotalChargeUsd) > 0);
        throw new Error('Ambiguous response');
      },
    }),
  } as unknown as ApifyClient;
  const client = new ApifySocial(() => fake);
  await assert.rejects(client.start('instagram', source), /Ambiguous/);
  assert.equal(calls, 1);
});
test('image fetching rejects private and unsupported hosts before issuing a request', async () => {
  await assert.rejects(fetchSocialImage('http://127.0.0.1/image.jpg'));
  await assert.rejects(fetchSocialImage('https://attacker.example/image.jpg'));
});
test('vision receives backend-fetched bytes, with original text and null unknown dates', async () => {
  const previous = languageModel.respond,
    previousImage = socialImage.fetch;
  socialImage.fetch = async () => ({ mime: 'image/jpeg', data: 'FIXTURE_BYTES' });
  languageModel.respond = async (input) => {
    assert.match(JSON.stringify(input.input), /data:image\/jpeg;base64,FIXTURE_BYTES/);
    return {
      id: 'fixture',
      status: 'completed',
      calls: [],
      replay: [],
      refusal: false,
      usage: { inputTokens: 20, outputTokens: 20, credits: null },
      text: JSON.stringify({
        relevant: true,
        venuePlace: '京都',
        eventTitle: '展示',
        explicitDate: null,
        explicitTime: null,
        priceText: null,
        visibleText: '京都 展示',
        originalLanguage: 'ja',
        englishSummary: 'An exhibition in Kyoto.',
      }),
    };
  };
  try {
    const owner = crypto.randomUUID();
    await ensureOwner(owner);
    const result = await socialInterpret(
      { caption: '', alt: '', image: 'https://cdninstagram.com/fixture.jpg', place: 'Kyoto' },
      owner,
      'fixture',
      'fixture-image',
    );
    assert.equal(result?.explicitDate, null);
    assert.equal(result?.originalLanguage, 'ja');
  } finally {
    languageModel.respond = previous;
    socialImage.fetch = previousImage;
  }
});
