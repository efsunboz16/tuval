import type { ManagedPost, ManagedPosts } from '@tuval/shared';
import { z } from 'zod';

import { api } from '@/lib/api';
import { requestCookieHeader } from '@/lib/session';

/**
 * A club's posts as their writers see them (ROADMAP 6.5): the management list, the editor
 * and the preview. Drafts are nobody else's business, so nothing here is cached.
 */

async function asViewer() {
  const cookie = await requestCookieHeader();
  return {
    ...(cookie.includes('session_token') ? { headers: { cookie } } : {}),
    init: { cache: 'no-store' as const },
  };
}

/** Every post of the club, drafts too; null for anyone who does not write them. */
export async function loadManagedPosts(slug: string): Promise<ManagedPosts | null> {
  const res = await api.clubs[':slug'].posts.manage.$get({ param: { slug } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /clubs/:slug/posts/manage failed with ${status}`);
}

/** One post for its editor; null when it is not there or not the viewer's to write. */
export async function loadManagedPost(id: string): Promise<ManagedPost | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const res = await api.posts[':id'].edit.$get({ param: { id } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400 || status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /posts/:id/edit failed with ${status}`);
}
