import { parseAppLinkEnv, type AppLinkConfig } from '@tuval/shared';
import { connection } from 'next/server';

/**
 * The /.well-known files (ROADMAP 7.4): read from the environment on each request, so a
 * deployment sets the app's identity without a rebuild. No app configured: 404, so no
 * device caches a claim for an app that is not there. A malformed value: 500, logged.
 */
export async function appLinkFile(build: (config: AppLinkConfig) => unknown): Promise<Response> {
  await connection();
  let config: AppLinkConfig;
  try {
    config = parseAppLinkEnv(process.env);
  } catch (error) {
    console.error('app links: malformed IOS_APP_IDS / ANDROID_* settings', error);
    return new Response(null, { status: 500 });
  }
  const body = build(config);
  if (body === null) return new Response(null, { status: 404 });
  // Served as is, never redirected: both platforms refuse a redirect here.
  return Response.json(body, { headers: { 'cache-control': 'public, max-age=3600' } });
}
