import { z } from 'zod';

/** .env files write unset variables as empty strings; treat those as absent. */
const optional = z.preprocess((value) => (value === '' ? undefined : value), z.string().optional());

/**
 * Only variables the API reads today are listed. Each feature adds its own
 * (storage keys, ...) together with the code that needs them.
 * The full planned list lives in `.env.example`.
 */
/** 'true' / 'false' from the environment; anything else is an error. */
const flag = (fallback: boolean) =>
  z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .enum(['true', 'false'])
      .default(fallback ? 'true' : 'false')
      .transform((value) => value === 'true'),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Web origin. The only origin allowed by CORS. */
  APP_URL: z.url(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),

  BETTER_AUTH_SECRET: z.string().min(32),
  /** Where auth is reachable from outside: the web origin, which proxies /api to this service. */
  BETTER_AUTH_URL: z.url(),
  // Google sign-in is optional so tests and CI run without credentials.
  GOOGLE_CLIENT_ID_WEB: optional,
  GOOGLE_CLIENT_ID_ANDROID: optional,
  GOOGLE_CLIENT_ID_IOS: optional,
  GOOGLE_CLIENT_SECRET: optional,

  SMTP_URL: z.url({ protocol: /^smtps?$/ }),
  MAIL_FROM: z.string().min(3),

  // S3-compatible storage: RustFS locally, Cloudflare R2 in production.
  S3_ENDPOINT: z.url({ protocol: /^https?$/ }),
  S3_REGION: z.string().min(1).default('auto'),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_BUCKET_PUBLIC: z.string().min(3),
  S3_BUCKET_PRIVATE: z.string().min(3),
  /** Where objects in the public bucket are served from (bucket URL or CDN). */
  PUBLIC_ASSET_BASE_URL: z
    .url({ protocol: /^https?$/ })
    .transform((value) => value.replace(/\/+$/, '')),

  /**
   * The web's /internal/revalidate and the secret both sides share (ROADMAP 5.7). Without
   * them the web is not told of changes and its cached pages expire on their own.
   */
  WEB_REVALIDATE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  REVALIDATE_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),

  /**
   * Expo's push service (ROADMAP 8.8). Only needed once "enhanced push security" is turned
   * on for the project at expo.dev; pushes go out without it otherwise.
   */
  EXPO_ACCESS_TOKEN: optional,

  /**
   * The digitizer service (ROADMAP 9.2–9.4) and the secret both sides sign with. Without
   * them server digitization is off and the app digitizes on the phone (DIGITIZATION.md §5).
   */
  DIGITIZER_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  DIGITIZER_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),

  /** New clubs wait for a platform admin's approval before they are listed (ROADMAP 6.1). */
  CLUB_REQUIRES_APPROVAL: flag(true),

  /** Run the pg-boss worker inside the API process (one service on free hosting). */
  WORKER_INLINE: flag(true),
});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(issues: string[]) {
    super(`Invalid environment variables:\n${issues.map((line) => `  - ${line}`).join('\n')}`);
    this.name = 'EnvError';
  }
}

/** Validates a raw environment. Throws `EnvError` naming every bad variable. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  return result.data;
}

function loadEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    if (error instanceof EnvError) {
      // The logger depends on env, so this is the one place that writes to stderr directly.
      console.error(`${error.message}\n\nCopy .env.example to .env and fill in the values.`);
      process.exit(1);
    }
    throw error;
  }
}

export const env = loadEnv();
