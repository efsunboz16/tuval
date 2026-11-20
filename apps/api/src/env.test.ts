import { describe, expect, it } from 'vitest';

import { EnvError, parseEnv } from './env';

const valid = {
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgres://tuval:tuval@localhost:5432/tuval',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:3000',
  SMTP_URL: 'smtp://localhost:1025',
  MAIL_FROM: 'Tuval <test@example.com>',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY_ID: 'tuval',
  S3_SECRET_ACCESS_KEY: 'tuval12345',
  S3_BUCKET_PUBLIC: 'tuval-public',
  S3_BUCKET_PRIVATE: 'tuval-private',
  PUBLIC_ASSET_BASE_URL: 'http://localhost:9000/tuval-public',
};

describe('parseEnv', () => {
  it('applies defaults for optional variables', () => {
    expect(parseEnv(valid)).toEqual({
      ...valid,
      NODE_ENV: 'development',
      PORT: 4000,
      LOG_LEVEL: 'info',
      S3_REGION: 'auto',
      CLUB_REQUIRES_APPROVAL: true,
      WORKER_INLINE: true,
    });
  });

  it('reads CLUB_REQUIRES_APPROVAL as a flag, on unless turned off', () => {
    expect(parseEnv({ ...valid, CLUB_REQUIRES_APPROVAL: 'false' }).CLUB_REQUIRES_APPROVAL).toBe(
      false,
    );
    expect(() => parseEnv({ ...valid, CLUB_REQUIRES_APPROVAL: '1' })).toThrow(
      /CLUB_REQUIRES_APPROVAL/,
    );
  });

  it('reads WORKER_INLINE as a true/false flag', () => {
    expect(parseEnv({ ...valid, WORKER_INLINE: 'false' }).WORKER_INLINE).toBe(false);
    expect(parseEnv({ ...valid, WORKER_INLINE: '' }).WORKER_INLINE).toBe(true);
    expect(() => parseEnv({ ...valid, WORKER_INLINE: 'yes' })).toThrow(/WORKER_INLINE/);
  });

  it('drops a trailing slash from the public asset URL', () => {
    expect(
      parseEnv({ ...valid, PUBLIC_ASSET_BASE_URL: 'https://cdn.example/' }).PUBLIC_ASSET_BASE_URL,
    ).toBe('https://cdn.example');
  });

  it('treats empty optional variables as absent and rejects a short secret', () => {
    expect(parseEnv({ ...valid, GOOGLE_CLIENT_SECRET: '' }).GOOGLE_CLIENT_SECRET).toBeUndefined();
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: 'short' })).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => parseEnv({ ...valid, SMTP_URL: 'http://localhost' })).toThrow(/SMTP_URL/);
  });

  it('coerces PORT to a number', () => {
    expect(parseEnv({ ...valid, PORT: '5000' }).PORT).toBe(5000);
  });

  it('names every missing variable', () => {
    expect(() => parseEnv({})).toThrow(EnvError);
    expect(() => parseEnv({})).toThrow(/APP_URL/);
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a DATABASE_URL that is not a postgres URL', () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: 'mysql://localhost/tuval' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejects an out-of-range PORT and an unknown NODE_ENV', () => {
    expect(() => parseEnv({ ...valid, PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
