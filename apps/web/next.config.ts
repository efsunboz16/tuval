import { existsSync } from 'node:fs';
import path from 'node:path';

import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

// One .env at the repo root serves every app. Real environment variables win over it.
const rootEnv = path.resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const isDev = process.env.NODE_ENV !== 'production';
/**
 * Development web upload (ROADMAP 4.5): `*.dev.tsx` files are pages only with this flag,
 * so without it their code is not in the build at all. Fixed at build time.
 */
const devWebUpload = process.env.DEV_WEB_UPLOAD === 'true';
// HTTPS-only headers follow the public address, not the build mode: a production build
// served over http://localhost (CI end-to-end tests) must not upgrade or pin anything.
const servedOverHttps = (process.env.NEXT_PUBLIC_APP_URL ?? '').startsWith('https://');
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const assetOrigin = new URL(
  process.env.NEXT_PUBLIC_ASSET_BASE_URL ?? 'http://localhost:9000/tuval-public',
).origin;
// Browsers upload straight to storage with presigned PUT URLs (ARCHITECTURE.md §8.3).
const uploadOrigin = new URL(process.env.S3_ENDPOINT ?? 'http://localhost:9000').origin;

// Baseline policy. Next.js injects inline scripts, so script-src keeps 'unsafe-inline'
// until the nonce-based policy planned for the security pass (ROADMAP 10.6).
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${assetOrigin}`,
  "font-src 'self' data:",
  `connect-src 'self' ${uploadOrigin}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(servedOverHttps ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ...(servedOverHttps
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  pageExtensions: devWebUpload ? ['tsx', 'ts', 'dev.tsx'] : ['tsx', 'ts'],
  // Inlined into the build, so the panel link and the page always agree.
  env: { DEV_WEB_UPLOAD: devWebUpload ? 'true' : 'false' },
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ['@tuval/shared', '@tuval/tokens'],

  // The browser only ever talks to this origin, so auth cookies stay first-party.
  rewrites: () => Promise.resolve([{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }]),

  // API responses are proxied as-is and carry their own, stricter headers.
  headers: () => Promise.resolve([{ source: '/((?!api/).*)', headers: securityHeaders }]),
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
