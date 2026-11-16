/**
 * Tests use their own database so they can never touch development data.
 * Deliberately not read from DATABASE_URL: a shell that exports the dev URL
 * must not redirect the test suite. CI sets TEST_DATABASE_URL.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://tuval:tuval@localhost:5432/tuval_test';
