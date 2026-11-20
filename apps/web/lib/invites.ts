import { INVITE_TOKEN_PATTERN, type ClubInvites, type InvitePreview } from '@tuval/shared';
import QRCode from 'qrcode';

import { api } from '@/lib/api';
import { invitePath } from '@/lib/club-paths';
import { requestCookieHeader } from '@/lib/session';
import { absoluteUrl } from '@/lib/site';

/**
 * Invite links on the web (ROADMAP 6.3): the club's management page and /davet/[token].
 * Both depend on who asks and carry a capability, so nothing here is cached.
 */

async function asViewer() {
  const cookie = await requestCookieHeader();
  return {
    ...(cookie.includes('session_token') ? { headers: { cookie } } : {}),
    init: { cache: 'no-store' as const },
  };
}

/** The club's links (admins and owner; the layout already checked). */
export async function loadClubInvites(slug: string): Promise<ClubInvites | null> {
  const res = await api.clubs[':slug'].invites.$get({ param: { slug } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /clubs/:slug/invites failed with ${status}`);
}

/** What the link leads to, or null for a link that is not there. */
export async function loadInvitePreview(token: string): Promise<InvitePreview | null> {
  if (!INVITE_TOKEN_PATTERN.test(token)) return null;
  const res = await api.invites[':token'].$get({ param: { token } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 404 || status === 400) return null;
  throw new Error(`GET /invites/:token failed with ${status}`);
}

export function inviteUrl(token: string): string {
  return absoluteUrl(invitePath(token));
}

/** The link as a QR code: an SVG data URL, made on the server so no script is sent. */
export async function inviteQrDataUrl(token: string): Promise<string> {
  const svg = await QRCode.toString(inviteUrl(token), {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    color: { dark: '#1b1b1b', light: '#ffffff' },
  });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}
