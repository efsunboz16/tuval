import { cpSync } from 'node:fs';

import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    worker: 'src/worker.ts',
    migrate: 'src/scripts/migrate.ts',
  },
  outDir: 'dist',
  format: 'esm',
  platform: 'node',
  target: 'node24',
  clean: true,
  sourcemap: true,
  // Workspace packages ship TypeScript source, so they are compiled into the bundle.
  // Everything else stays external and comes from node_modules at runtime.
  noExternal: [/^@tuval\//],
  // runMigrations() looks for ./migrations next to the running file.
  onSuccess: () => {
    cpSync('src/db/migrations', 'dist/migrations', { recursive: true });
    return Promise.resolve();
  },
});
