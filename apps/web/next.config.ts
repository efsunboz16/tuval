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
// Browsers upload straight to storage with presigned PUT URLs (ARCHITECTURE.md §8.3), and
// show private images through presigned GETs from it (the live event's works, 11.3–11.6).
const uploadOrigin = new URL(process.env.S3_ENDPOINT ?? 'http://localhost:9000').origin;
/**
 * A rehearsal with phones on the local network (ROADMAP 11.6, docs/TELEFON-PROVASI.md):
 * the dev server answers those hosts too. Comma-separated hosts, development only.
 */
const devOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

// Baseline policy. Next.js injects inline scripts, so script-src keeps 'unsafe-inline'
// until the nonce-based policy planned for the security pass (ROADMAP 10.6).
const contentSecurityPolicy = (frameAncestors: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${assetOrigin}${uploadOrigin === assetOrigin ? '' : ` ${uploadOrigin}`}`,
    "font-src 'self' data:",
    `connect-src 'self' ${uploadOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
    ...(servedOverHttps ? ['upgrade-insecure-requests'] : []),
  ].join('; ');

/** `framing`: whether this site may show the page in a frame (only the panel's preview). */
const securityHeaders = (framing: 'none' | 'self') => [
  {
    key: 'Content-Security-Policy',
    value: contentSecurityPolicy(framing === 'self' ? "'self'" : "'none'"),
  },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: framing === 'self' ? 'SAMEORIGIN' : 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // The guided camera (ROADMAP 12.2) films the work on this site's own pages; no frame or
  // other origin gets the camera, and nothing here needs the microphone or the location.
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  ...(servedOverHttps
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  ...(isDev && devOrigins.length > 0 ? { allowedDevOrigins: devOrigins } : {}),
  pageExtensions: devWebUpload ? ['tsx', 'ts', 'dev.tsx'] : ['tsx', 'ts'],
  // Inlined into the build, so the panel link and the page always agree.
  env: { DEV_WEB_UPLOAD: devWebUpload ? 'true' : 'false' },
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ['@tuval/shared', '@tuval/tokens'],

  // The browser only ever talks to this origin, so auth cookies stay first-party.
  rewrites: () => Promise.resolve([{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }]),

  // API responses are proxied as-is and carry their own, stricter headers. The portfolio
  // preview (/onizleme) is shown in a frame on /panel/portfolyo, on this origin only.
  headers: () =>
    Promise.resolve([
      { source: '/((?!api/|onizleme/).*)', headers: securityHeaders('none') },
      { source: '/onizleme/:path*', headers: securityHeaders('self') },
      // An invite link is a capability: it is not handed on in Referer (ROADMAP 6.3).
      { source: '/davet/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] },
      // So is the QR upload link's token (ROADMAP 7.3).
      { source: '/m/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] },
    ]),
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
