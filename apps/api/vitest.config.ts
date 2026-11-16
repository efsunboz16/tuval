import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Defaults match docker-compose.yml; CI overrides DATABASE_URL.
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      APP_URL: 'http://localhost:3000',
      DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://tuval:tuval@localhost:5432/tuval',
    },
  },
});
