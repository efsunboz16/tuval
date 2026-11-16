import { defineConfig } from 'vitest/config';

import { TEST_DATABASE_URL } from './src/test/config.ts';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    globalSetup: ['./src/test/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      APP_URL: 'http://localhost:3000',
      DATABASE_URL: TEST_DATABASE_URL,
      BETTER_AUTH_SECRET: 'test-only-secret-test-only-secret-0000',
      BETTER_AUTH_URL: 'http://localhost:3000',
      SMTP_URL: 'smtp://localhost:1025',
      MAIL_FROM: 'Tuval <test@example.com>',
    },
  },
});
