import { neon } from '@neondatabase/serverless';
import { migrations } from './db/migrations.ts';
const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) throw new Error('DATABASE_URL_UNPOOLED is required for migrations.');
const client = neon(url);
await client.query(
  'CREATE TABLE IF NOT EXISTS sole_migrations(name text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())',
);
for (const migration of await migrations()) {
  const applied = await client.query('SELECT name FROM sole_migrations WHERE name=$1', [
    migration.name,
  ]);
  if (applied.length) continue;
  await client.transaction([
    ...migration.statements.map((s) => client.query(s)),
    client.query('INSERT INTO sole_migrations(name) VALUES($1)', [migration.name]),
  ]);
  console.log('Applied migration ' + migration.name);
}
