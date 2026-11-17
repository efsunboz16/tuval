import type { Me } from '@tuval/shared';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';

import { api } from './api';
import { signInPathFor } from './paths';

/** Cookie header of the incoming request, for forwarding to the API from server components. */
export async function requestCookieHeader(): Promise<string> {
  return (await cookies()).toString();
}

/**
 * The signed-in user, or null. Server components only.
 * Forwards the request's cookies to the API; runs at most once per request.
 */
export const getSession = cache(async (): Promise<Me | null> => {
  const cookie = await requestCookieHeader();
  // No session cookie: skip the round trip.
  if (!cookie.includes('session_token')) return null;

  const res = await api.me.$get(undefined, { headers: { cookie } });
  // Read the status as a plain number: the typed client only knows the documented ones.
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401) return null;
  throw new Error(`GET /me failed with ${status}`);
});

/** For pages and layouts that need a session: redirects to sign-in and comes back afterwards. */
export async function requireSession(returnTo: string): Promise<Me> {
  const session = await getSession();
  if (!session) redirect(signInPathFor(returnTo));
  return session;
}
