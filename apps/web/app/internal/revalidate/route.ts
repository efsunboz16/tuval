import { timingSafeEqual } from 'node:crypto';

import { revalidateRequestSchema } from '@tuval/shared';
import { revalidateTag } from 'next/cache';

/**
 * POST /internal/revalidate (ROADMAP 5.7, ARCHITECTURE.md §8.8): the API names the cache
 * tags a change made stale, with the secret both sides share. Not under /api, which is
 * proxied to the API. Without a configured secret the endpoint does not exist.
 *
 * Tags expire at once (`expire: 0`) rather than serving stale data while refreshing:
 * a work its artist just hid must not be shown even once more.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return new Response(null, { status: 404 });
  if (!authorized(request.headers.get('authorization'), secret)) {
    return Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const parsed = revalidateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: { code: 'VALIDATION_ERROR' } }, { status: 400 });
  }

  const tags = [...new Set(parsed.data.tags)];
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return Response.json({ revalidated: tags });
}

/** `Bearer <secret>`, compared in constant time. */
function authorized(header: string | null, secret: string): boolean {
  const given = Buffer.from(header?.startsWith('Bearer ') ? header.slice(7) : '');
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
