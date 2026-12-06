import { readFile, writeFile } from 'node:fs/promises';
// Run before Vercel reads routing configuration, before `vercel deploy`.
const target = new URL(process.env.BACKEND_URL || 'https://missing.invalid');
if (
  target.protocol !== 'https:' ||
  !target.hostname.endsWith('.vercel.app') ||
  target.username ||
  target.password ||
  target.port ||
  target.pathname !== '/' ||
  target.search ||
  target.hash
)
  throw new Error('BACKEND_URL must be the paired HTTPS Vercel deployment origin.');
const file = new URL('../vercel.json', import.meta.url);
const config = JSON.parse(await readFile(file, 'utf8'));
config.rewrites[0].destination = target.origin + '/api/:path*';
await writeFile(file, JSON.stringify(config, null, 2) + '\n');
console.log(
  'Frontend rewrite paired. Deploy this working tree without committing the generated deployment URL.',
);
