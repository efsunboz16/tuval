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
      // Separate buckets, so tests never touch development uploads.
      S3_ENDPOINT: 'http://localhost:9000',
      S3_REGION: 'auto',
      S3_ACCESS_KEY_ID: 'tuval',
      S3_SECRET_ACCESS_KEY: 'tuval12345',
      S3_BUCKET_PUBLIC: 'tuval-test-public',
      S3_BUCKET_PRIVATE: 'tuval-test-private',
      PUBLIC_ASSET_BASE_URL: 'http://localhost:9000/tuval-test-public',
    },
  },
});
