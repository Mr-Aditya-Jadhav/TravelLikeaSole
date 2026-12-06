// Opt-in metered provider checks. Real calls, never fixture replays.
import { webProvider } from './providers/tavily.ts';
import { languageModel } from './providers/openai.ts';
const provider = process.argv.find((a) => a.startsWith('--provider='))?.split('=')[1];
if (!process.argv.includes('--metered') || !['tavily', 'openai'].includes(provider || ''))
  throw new Error(
    'Use --metered --provider=tavily or --metered --provider=openai. These requests incur provider charges.',
  );
if (provider === 'tavily') {
  const search = await webProvider.search({ query: 'Kyoto Fushimi Inari official shrine' });
  const news = await webProvider.search({
    query: 'Kyoto travel advisories closures',
    topic: 'news',
    recencyDays: 30,
  });
  const extract = await webProvider.extract(
    ['https://inari.jp/en/'],
    'Official name, location, opening hours and admission price.',
  );
  if (!search.results.length || !extract.results.length)
    throw new Error('Live Tavily check produced insufficient usable source content.');
  console.log(
    JSON.stringify({
      provider,
      live: true,
      searchResults: search.results.length,
      newsResults: news.results.length,
      extractedPages: extract.results.length,
      failedPages: extract.errors.length,
      requestIds: [search.requestId, news.requestId, extract.requestId],
    }),
  );
} else {
  for (const model of [process.env.OPENAI_MODEL_FAST, process.env.OPENAI_MODEL_MAIN]) {
    if (!model) throw new Error('Configure both OpenAI model names.');
    const result = await languageModel.respond({
      model,
      instructions:
        'This is a live connectivity and strict-schema check, not travel research. Return ok true.',
      input: [{ role: 'user', content: 'Return the requested connectivity check.' }],
      schemaName: 'connectivity',
      schema: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
        additionalProperties: false,
      },
      maxOutputTokens: 300,
    });
    if (result.status !== 'completed' || result.refusal || JSON.parse(result.text).ok !== true)
      throw new Error('OpenAI did not complete the strict-schema connectivity check.');
    console.log(
      JSON.stringify({ provider, model, live: true, id: result.id, usage: result.usage }),
    );
  }
}
