/** Club addresses (ROADMAP 6.2). Free of server-only imports, so client components use them too. */

export const CLUBS_PATH = '/kulupler';
export const NEW_CLUB_PATH = `${CLUBS_PATH}/yeni`;

export function clubPath(slug: string): string {
  return `${CLUBS_PATH}/${slug}`;
}

export function clubSettingsPath(slug: string): string {
  return `${clubPath(slug)}/yonetim/ayarlar`;
}

export function clubInvitesPath(slug: string): string {
  return `${clubPath(slug)}/yonetim/davetler`;
}

/** An invite link's page (ROADMAP 6.3). */
export const INVITE_PATH = '/davet';

export function invitePath(token: string): string {
  return `${INVITE_PATH}/${token}`;
}

/** The club's people in its management (ROADMAP 6.4). */
export function clubMembersManagePath(slug: string): string {
  return `${clubPath(slug)}/yonetim/uyeler`;
}

/** The club's posts in its management (ROADMAP 6.5): the list, a post's editor, its preview. */
export function clubPostsManagePath(slug: string): string {
  return `${clubPath(slug)}/yonetim/paylasimlar`;
}

export function clubPostEditPath(slug: string, postId: string): string {
  return `${clubPostsManagePath(slug)}/${postId}`;
}

export function clubPostPreviewPath(slug: string, postId: string): string {
  return `${clubPostEditPath(slug, postId)}/onizleme`;
}
