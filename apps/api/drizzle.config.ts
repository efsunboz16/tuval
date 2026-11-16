import { existsSync } from 'node:fs';

import { defineConfig } from 'drizzle-kit';

// drizzle-kit runs from apps/api; the shared .env lives at the repo root.
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './src/db/migrations',
  // camelCase in TypeScript, snake_case in the database. Must match createDb().
  casing: 'snake_case',
  dbCredentials: {
    // `generate` never connects; `studio` fails with a clear error if this is empty.
    url: process.env.DATABASE_URL ?? '',
  },
  strict: true,
  verbose: true,
});
