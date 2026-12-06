import { readFile } from 'node:fs/promises';
if (process.env.VERCEL === '1') {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const expected = new URL(process.env.BACKEND_URL || 'https://missing.invalid');
  if (
    !expected.hostname.endsWith('.vercel.app') ||
    config.rewrites[0].destination !== expected.origin + '/api/:path*'
  )
    throw new Error(
      'Pair this frontend before deployment with npm run pair:frontend and set the matching BACKEND_URL.',
    );
}
