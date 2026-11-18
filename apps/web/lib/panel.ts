import type { OwnArtwork, OwnPortfolio } from '@tuval/shared';

import { api } from '@/lib/api';
import { requestCookieHeader } from '@/lib/session';

/** Panel data (ROADMAP 4.8), fetched on the server with the visitor's own session. */

/** The most works the panel lists at once (v1: no paging in the list). */
export const PANEL_MAX_ARTWORKS = 1000;
const PAGE_SIZE = 48;

/** Every one of my works in portfolio order, private and unfinished ones included. */
export async function loadOwnArtworks(): Promise<OwnArtwork[]> {
  const cookie = await requestCookieHeader();
  const artworks: OwnArtwork[] = [];
  let cursor: string | undefined;
  do {
    const res = await api.me.artworks.$get(
      { query: { limit: String(PAGE_SIZE), ...(cursor ? { cursor } : {}) } },
      { headers: { cookie } },
    );
    if (res.status !== 200) throw new Error(`GET /me/artworks failed with ${res.status}`);
    const page = await res.json();
    artworks.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && artworks.length < PANEL_MAX_ARTWORKS);
  return artworks.slice(0, PANEL_MAX_ARTWORKS);
}

export async function loadOwnPortfolio(): Promise<OwnPortfolio> {
  const res = await api.me.portfolio.$get(undefined, {
    headers: { cookie: await requestCookieHeader() },
  });
  if (res.status !== 200) throw new Error(`GET /me/portfolio failed with ${res.status}`);
  return res.json();
}

/** How the account can sign in: a password (`credential`) and/or linked providers. */
export async function loadSignInMethods(): Promise<{
  password: boolean;
  /** The linked Google account's id at Google, needed to unlink it; null when not linked. */
  googleAccountId: string | null;
}> {
  const res = await fetch(
    `${process.env.API_URL ?? 'http://localhost:4000'}/api/auth/list-accounts`,
    {
      headers: { cookie: await requestCookieHeader() },
      cache: 'no-store',
    },
  );
  if (!res.ok) throw new Error(`GET /api/auth/list-accounts failed with ${res.status}`);
  const accounts = (await res.json()) as { providerId: string; accountId: string }[];
  return {
    password: accounts.some((account) => account.providerId === 'credential'),
    googleAccountId: accounts.find((account) => account.providerId === 'google')?.accountId ?? null,
  };
}

/** Google sign-in is offered only when the API has it configured (same variables). */
export function googleSignInEnabled(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID_WEB && process.env.GOOGLE_CLIENT_SECRET);
}
