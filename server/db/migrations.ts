import { readFile, readdir } from 'node:fs/promises';
export async function migrations() {
  const root = new URL('./', import.meta.url);
  return Promise.all(
    (await readdir(root))
      .filter((n) => /^\d+_.*\.sql$/.test(n))
      .sort()
      .map(async (name) => {
        const text = await readFile(new URL(name, root), 'utf8');
        return {
          name,
          statements: text
            .split(text.includes('--> statement-breakpoint') ? '--> statement-breakpoint' : ';')
            .map((s) => s.trim())
            .filter(Boolean),
        };
      }),
  );
}
