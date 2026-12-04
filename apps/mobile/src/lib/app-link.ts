import { INVITE_TOKEN_PATTERN, uploadSessionTokenSchema } from '@tuval/shared';
import type { Href } from 'expo-router';

// The links the app answers (ARCHITECTURE.md §9): the web's "Eser ekle" QR code
// (/m/yukle/<token>), club invites (/davet/<token>) and a live event's stage code
// (/etkinlikler/<slug>, ROADMAP 11.1) and its room (/etkinlikler/<slug>/oda, 11.9), either as https addresses on the site or with the
// app's own scheme (tuval://m/yukle/<token>).

export type AppLink =
  | { kind: 'upload'; token: string }
  | { kind: 'invite'; token: string }
  | { kind: 'live_event'; slug: string }
  | { kind: 'live_room'; slug: string };

/** A slug as the API makes them: lowercase words and a short id, joined by hyphens. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Reads a scanned code or an opened address. Any host is accepted: the token is the whole
 * secret, and a code only ever works for the account that made it (claim checks that).
 */
export function parseAppLink(text: string): AppLink | null {
  let path: string;
  try {
    const url = new URL(text.trim());
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      path = url.pathname;
    } else {
      // tuval://m/yukle/x parses with "m" as the host; tuval:///m/yukle/x without one.
      path = `/${url.host}${url.pathname}`;
    }
  } catch {
    return null;
  }
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 3 && parts[0] === 'm' && parts[1] === 'yukle') {
    const token = parts[2]!;
    return uploadSessionTokenSchema.safeParse(token).success ? { kind: 'upload', token } : null;
  }
  if (parts.length === 2 && parts[0] === 'davet') {
    const token = parts[1]!;
    return INVITE_TOKEN_PATTERN.test(token) ? { kind: 'invite', token } : null;
  }
  const room = parts.length === 3 && parts[2] === 'oda';
  if ((parts.length === 2 || room) && parts[0] === 'etkinlikler' && parts[1] !== 'katil') {
    const slug = parts[1]!;
    if (slug.length > 200 || !SLUG_PATTERN.test(slug)) return null;
    return { kind: room ? 'live_room' : 'live_event', slug };
  }
  return null;
}

/**
 * The signed-in screen a link opens: connecting is a step of the upload flow, an invite
 * has its own page. The root-level /m/yukle and /davet routes are only gates to these.
 */
export function screenOf(link: AppLink): Href {
  switch (link.kind) {
    case 'upload':
      return { pathname: '/yukle/baglan', params: { token: link.token } };
    case 'invite':
      return { pathname: '/katil/[token]', params: { token: link.token } };
    case 'live_event':
      return { pathname: '/etkinlikler/[slug]', params: { slug: link.slug } };
    case 'live_room':
      return { pathname: '/etkinlikler/[slug]/oda', params: { slug: link.slug } };
  }
}
