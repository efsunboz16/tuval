/** Club addresses (ROADMAP 6.2). Free of server-only imports, so client components use them too. */

export const CLUBS_PATH = '/kulupler';
export const NEW_CLUB_PATH = `${CLUBS_PATH}/yeni`;

export function clubPath(slug: string): string {
  return `${CLUBS_PATH}/${slug}`;
}

export function clubSettingsPath(slug: string): string {
  return `${clubPath(slug)}/yonetim/ayarlar`;
}
