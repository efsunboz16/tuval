import type { ArtworkStatus, ArtworkVisibility, PostStatus, PostVisibility } from '@tuval/shared';

import { AppError } from './errors';
import type { Actor } from './session';

/**
 * Authorisation matrix (ARCHITECTURE.md §6) as a pure function.
 * Every service function calls `assertCan` before touching data; the UI hiding a
 * button is never the check. Club and editorial rows are added with their features.
 * Visitors (no actor) may only view; viewing a hidden resource is answered as "not
 * found" by the services, so its existence does not leak.
 */

export type ProfileAction =
  'profile.view' | 'profile.read' | 'profile.update' | 'username.change' | 'portfolio.update';
/** The account itself: asking for its deletion, and taking that request back. */
export type AccountAction = 'account.delete' | 'account.restore';
export type ArtworkAction =
  | 'artwork.view'
  | 'artwork.list-own'
  | 'artwork.create'
  | 'artwork.update'
  | 'artwork.delete'
  | 'artwork.like';
/** Reading the magazine; writing posts arrives with clubs (ROADMAP 6.5). */
export type PostAction = 'post.view';
export type Action = ProfileAction | AccountAction | ArtworkAction | PostAction;

export interface ProfileResource {
  type: 'profile';
  ownerId: string;
  /** Needed for `profile.view`: whether the owner has made the portfolio public. */
  published?: boolean;
  /** Needed for `profile.view`: suspended owners are hidden from everyone else. */
  ownerActive?: boolean;
}

/**
 * An artwork as the rules need it. For `artwork.create` it is the work about to be made
 * (only `ownerId` matters); every other action describes the stored row.
 */
export interface ArtworkResource {
  type: 'artwork';
  ownerId: string;
  visibility?: ArtworkVisibility;
  status?: ArtworkStatus;
  deleted?: boolean;
  /** The owner's portfolio is published and the owner is not suspended. */
  ownerPublic?: boolean;
}

/** A post as the reading rules need it (ARCHITECTURE.md §5.7, §8.5). */
export interface PostResource {
  type: 'post';
  /** null: a platform editorial. */
  clubId: string | null;
  visibility: PostVisibility;
  status: PostStatus;
  publishedAt: Date | null;
  deleted: boolean;
  /** Club posts only: the club is active (not pending approval, not suspended). */
  clubActive?: boolean;
  /** Club posts only: the viewer is an active member of the club. */
  viewerIsMember?: boolean;
}

export type Resource = ProfileResource | ArtworkResource | PostResource;

/** Actions that only read; allowed for suspended accounts so they can still see their data. */
const READ_ACTIONS: ReadonlySet<Action> = new Set(['profile.read', 'artwork.list-own']);

/**
 * Whether people other than the owner may see an artwork: shown somewhere (not private),
 * processed, not deleted, and its artist's portfolio is public.
 */
function visibleToOthers(resource: ArtworkResource): boolean {
  return (
    resource.visibility !== undefined &&
    resource.visibility !== 'private' &&
    resource.status === 'ready' &&
    resource.deleted !== true &&
    resource.ownerPublic === true
  );
}

/**
 * Whether a post can be read: out (published, its time has come), not deleted, and for a
 * club's post the club is active. `members` posts need an active membership; platform
 * admins read them too (§6). Drafts and scheduled posts are seen through the management
 * screens (ROADMAP 6.5), never here.
 */
function postVisible(actor: Actor | null, resource: PostResource, now = new Date()): boolean {
  if (resource.deleted || resource.status !== 'published') return false;
  if (!resource.publishedAt || resource.publishedAt > now) return false;
  if (resource.clubId === null) return resource.visibility === 'public';
  if (resource.clubActive !== true) return false;
  if (resource.visibility === 'public') return true;
  if (!actor || actor.status !== 'active') return false;
  return resource.viewerIsMember === true || actor.platformRole === 'admin';
}

export function can(actor: Actor | null, action: Action, resource: Resource): boolean {
  // Open to visitors: looking at a public profile or artwork. Owners always see their own.
  if (action === 'profile.view' && resource.type === 'profile') {
    if (actor?.userId === resource.ownerId) return true;
    return resource.published === true && resource.ownerActive === true;
  }
  if (action === 'artwork.view' && resource.type === 'artwork') {
    if (resource.deleted === true) return false;
    if (actor?.userId === resource.ownerId) return true;
    return visibleToOthers(resource);
  }

  if (action === 'post.view' && resource.type === 'post') {
    return postVisible(actor, resource);
  }

  if (!actor) return false;

  // The one write a deletion-pending account makes: taking the request back. Suspended
  // accounts cannot, so a suspension is not lifted by asking for deletion and cancelling.
  if (action === 'account.restore') {
    return (
      resource.type === 'profile' &&
      resource.ownerId === actor.userId &&
      actor.status === 'pending_deletion'
    );
  }

  // Suspended and deletion-pending accounts cannot perform any write.
  if (!READ_ACTIONS.has(action) && actor.status !== 'active') return false;

  // Posts are only read for now (above); their writes arrive with clubs.
  if (resource.type === 'post') return false;

  const owns = resource.ownerId === actor.userId;
  switch (action) {
    case 'profile.read':
    case 'profile.update':
    case 'username.change':
    case 'portfolio.update':
    case 'account.delete':
      return resource.type === 'profile' && owns;
    case 'artwork.list-own':
      return resource.type === 'artwork' && owns;
    case 'artwork.create':
      return resource.type === 'artwork' && owns;
    case 'artwork.update':
    case 'artwork.delete':
      return resource.type === 'artwork' && owns && resource.deleted !== true;
    case 'artwork.like':
      // Likes measure other people's interest: not your own work, and only what you can see.
      return resource.type === 'artwork' && !owns && visibleToOthers(resource);
    default:
      return false;
  }
}

/** Throws UNAUTHENTICATED without an actor, FORBIDDEN when the actor may not do this. */
export function assertCan(
  actor: Actor | null,
  action: Action,
  resource: Resource,
): asserts actor is Actor {
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  if (!can(actor, action, resource)) {
    throw new AppError('FORBIDDEN', 'You are not allowed to do this', { action });
  }
}
