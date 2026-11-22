import { INVITE_TOKEN_PATTERN, uploadSessionTokenSchema } from '@tuval/shared';
import type { Href } from 'expo-router';

// The links the app answers (ARCHITECTURE.md §9): the web's "Eser ekle" QR code
// (/m/yukle/<token>) and club invites (/davet/<token>), either as https addresses on the
// site or with the app's own scheme (tuval://m/yukle/<token>).

export type AppLink = { kind: 'upload'; token: string } | { kind: 'invite'; token: string };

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
  return null;
}

/**
 * The signed-in screen a link opens: connecting is a step of the upload flow, an invite
 * has its own page. The root-level /m/yukle and /davet routes are only gates to these.
 */
export function screenOf(link: AppLink): Href {
  return link.kind === 'upload'
    ? { pathname: '/yukle/baglan', params: { token: link.token } }
    : { pathname: '/katil/[token]', params: { token: link.token } };
}
