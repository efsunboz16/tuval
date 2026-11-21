import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Pure logic only (messages, session state, layout maths, post HTML); screens are checked
// on the phone.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
