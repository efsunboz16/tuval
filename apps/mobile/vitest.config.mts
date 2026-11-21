import { defineConfig } from 'vitest/config';

// Pure logic only (messages, session state); screens are checked on the phone.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
