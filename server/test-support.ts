import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrations } from './db/migrations.ts';
import { sql } from 'drizzle-orm';
import { Store, store } from './store.ts';
export async function testDatabase(global = false) {
  const client = new PGlite();
  for (const migration of await migrations())
    for (const statement of migration.statements) await client.exec(statement);
  const executor = drizzle(client);
  const database = global ? store : new Store(executor);
  if (global) store.use(executor);
  return { store: database, close: () => client.close() };
}

export async function ensureOwner(owner: string) {
  await store.query(sql`INSERT INTO users(id) VALUES(${owner}::uuid) ON CONFLICT DO NOTHING`);
}
