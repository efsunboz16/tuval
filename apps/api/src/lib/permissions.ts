import {
  clubRoleAbove,
  type ArtworkStatus,
  type ArtworkVisibility,
  type ClubRole,
  type ClubStatus,
  type ClubVisibility,
  type CompetitionEligibility,
  type LiveEventAudience,
  type PostStatus,
  type PostVisibility,
} from '@tuval/shared';

import { AppError } from './errors';
import type { Actor } from './session';

/**
 * Authorisation matrix (ARCHITECTURE.md §6) as a pure function.
 * Every service function calls `assertCan` before touching data; the UI hiding a
 * button is never the check. Every row of the matrix is here, also those whose endpoints
 * arrive later in Phase 6; `permissions.test.ts` checks each cell.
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
/** Reading the magazine; writing posts is a club action (below) or an editorial one. */
export type PostAction = 'post.view';
/** Done in a club, by its roles (ARCHITECTURE.md §6). */
export type ClubAction =
  /** See the club's page: public and active, or the viewer belongs to it. */
  | 'club.view'
  | 'club.members.view'
  /** Read the club's `members` posts. */
  | 'club.posts.view-members'
  /** Add one's own works to the club's gallery (ROADMAP 6.6). */
  | 'club.gallery.add'
  /** Take someone else's work out of the club's gallery (ROADMAP 6.6). */
  | 'club.gallery.moderate'
  /** Write a draft announcement, news or event, and publish or schedule it (ROADMAP 6.5). */
  | 'club.post.draft'
  | 'club.post.publish'
  /** A platform admin takes a club's post down. */
  | 'club.post.hide'
  /** Create competitions, judge them, publish results (ROADMAP 6.7). */
  | 'club.competition.manage'
  /** Create, run and cancel live events (ROADMAP 11.1, docs/EVENTS.md §2). */
  | 'club.live_event.manage'
  /** Create and revoke invite links (ROADMAP 6.3). */
  | 'club.invite.manage'
  /** Answer requests to join (ROADMAP 6.4). */
  | 'club.requests.review'
  /** Change a member's role or remove them (ROADMAP 6.4): `ClubResource.target`. */
  | 'club.member.manage'
  /** The club's settings. */
  | 'club.update'
  | 'club.delete'
  | 'club.transfer'
  /** Leave the club; the owner hands it over first. */
  | 'club.leave'
  /**
   * Join through an invite link (ROADMAP 6.3): anyone signed in and outside the club. The
   * link stands in for seeing the club, so private and pending clubs take it too; the
   * service checks the link itself, and bans.
   */
  | 'club.join'
  /** Platform admins: approve, verify, suspend (ROADMAP 6.9). */
  | 'club.moderate';
/** Entering a competition (ROADMAP 6.7). */
export type CompetitionAction = 'competition.enter';
/** Seeing a live event and joining it (ROADMAP 11.1). */
export type LiveEventAction = 'live_event.view' | 'live_event.join' | 'live_event.vote';
/** Not tied to one club or person: the platform's own rows of the matrix. */
export type PlatformAction =
  | 'club.create'
  /** Write platform editorials (posts with clubId = null). */
  | 'editorial.write'
  /** Choose works and posts for the "seçki" (featured). */
  | 'content.feature'
  /** Review reports, hide content, suspend users (ROADMAP 6.9). */
  | 'platform.moderate'
  /** Report something one can see (ROADMAP 6.9); the service rules out one's own. */
  | 'report.create'
  /** Open, claim, complete or cancel one's own QR upload session (ROADMAP 7.1). */
  | 'upload.session'
  /** Have this device receive one's pushes (ROADMAP 8.8). */
  | 'push.register'
  /**
   * Stop this device receiving one's pushes: any signed-in account, suspended ones too, so
   * signing out of the phone always takes the device off.
   */
  | 'push.unregister';
export type Action =
  | ProfileAction
  | AccountAction
  | ArtworkAction
  | PostAction
  | ClubAction
  | CompetitionAction
  | LiveEventAction
  | PlatformAction;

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
  /** Club posts only: the club is active (not pending approval, not suspended) and not deleted. */
  clubActive?: boolean;
  /**
   * Club posts only: the club is public. A private club's posts stay with its members,
   * whatever their own visibility.
   */
  clubPublic?: boolean;
  /** Club posts only: the viewer is an active member of the club. */
  viewerIsMember?: boolean;
}

/**
 * A club as the rules need it. `viewerRole` is the actor's role in it while their
 * membership is active; null for visitors, non-members and banned members.
 */
export interface ClubResource {
  type: 'club';
  status: ClubStatus;
  visibility: ClubVisibility;
  deleted: boolean;
  viewerRole: ClubRole | null;
  /**
   * `club.member.manage` only: the member acted on, and for a role change the role they
   * would get.
   */
  target?: { role: ClubRole; nextRole?: ClubRole };
}

/** A competition as entering it needs it; open dates are checked by its service. */
export interface CompetitionResource {
  type: 'competition';
  club: Omit<ClubResource, 'type' | 'target'>;
  eligibility: CompetitionEligibility;
  /** The club's admins and owner may enter too (default false). */
  adminsCanEnter: boolean;
  /** Judges never enter. */
  viewerIsJudge: boolean;
}

/** A live event as seeing and joining it need it; its state is checked by its service. */
export interface LiveEventResource {
  type: 'live_event';
  club: Omit<ClubResource, 'type' | 'target'>;
  audience: LiveEventAudience;
  /** The viewer is banned from the club: an outsider who may not join either. */
  viewerBanned: boolean;
}

export interface PlatformResource {
  type: 'platform';
}

export type Resource =
  | ProfileResource
  | ArtworkResource
  | PostResource
  | ClubResource
  | CompetitionResource
  | LiveEventResource
  | PlatformResource;

/** Actions that only read; allowed for suspended accounts so they can still see their data. */
const READ_ACTIONS: ReadonlySet<Action> = new Set([
  'profile.read',
  'artwork.list-own',
  'club.view',
  'club.members.view',
  'club.posts.view-members',
]);

/** Roles that write the club's posts. */
const POST_ROLES: ReadonlySet<ClubRole> = new Set(['owner', 'admin', 'editor']);
/** Roles that run the club. */
const ADMIN_ROLES: ReadonlySet<ClubRole> = new Set(['owner', 'admin']);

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
  if (resource.visibility === 'public' && resource.clubPublic === true) return true;
  if (!actor || actor.status !== 'active') return false;
  return resource.viewerIsMember === true || actor.platformRole === 'admin';
}

/**
 * Whether a club's page can be seen. Deleted clubs are gone for everyone. A public,
 * active club is open to all; a private, pending or suspended one only to its members
 * and to platform admins.
 */
function clubVisible(actor: Actor | null, club: Omit<ClubResource, 'type' | 'target'>): boolean {
  if (club.deleted) return false;
  if (club.status === 'active' && club.visibility === 'public') return true;
  return club.viewerRole !== null || actor?.platformRole === 'admin';
}

/**
 * The club rows of the matrix. Reached with an actor; suspended and deletion-pending
 * accounts only for reads. A suspended club takes no writes, except members leaving it.
 */
function canInClub(actor: Actor, action: ClubAction, club: ClubResource): boolean {
  if (club.deleted) return false;
  const role = club.viewerRole;
  const platformAdmin = actor.platformRole === 'admin';
  switch (action) {
    case 'club.view':
      return clubVisible(actor, club);
    case 'club.members.view':
    case 'club.posts.view-members':
      return role !== null || platformAdmin;
    case 'club.leave':
      // The owner hands the club over first; the service says so.
      return role !== null && role !== 'owner';
    case 'club.join':
      return role === null && club.status !== 'suspended';
    case 'club.moderate':
      return platformAdmin;
    case 'club.post.hide':
      return platformAdmin;
    default:
      break;
  }

  if (club.status === 'suspended' || role === null) return false;
  switch (action) {
    case 'club.gallery.add':
      return true;
    case 'club.post.draft':
    case 'club.post.publish':
      return POST_ROLES.has(role);
    case 'club.competition.manage':
    case 'club.live_event.manage':
    case 'club.gallery.moderate':
    case 'club.invite.manage':
    case 'club.requests.review':
    case 'club.update':
      return ADMIN_ROLES.has(role);
    case 'club.delete':
    case 'club.transfer':
      return role === 'owner';
    case 'club.member.manage': {
      if (!ADMIN_ROLES.has(role) || !club.target) return false;
      const { role: targetRole, nextRole } = club.target;
      // The owner changes hands only by transfer; nobody acts on their own rank or above.
      if (targetRole === 'owner' || nextRole === 'owner') return false;
      if (!clubRoleAbove(role, targetRole)) return false;
      return nextRole === undefined || clubRoleAbove(role, nextRole);
    }
  }
}

/**
 * Entering a competition: members by default; anyone when it is open to all users and
 * the club is public; the club's admins and owner only if the competition allows it;
 * judges never.
 */
function canEnter(resource: CompetitionResource): boolean {
  const { club } = resource;
  if (club.deleted || club.status !== 'active' || resource.viewerIsJudge) return false;
  const role = club.viewerRole;
  if (role === null) {
    return resource.eligibility === 'all_users' && club.visibility === 'public';
  }
  return ADMIN_ROLES.has(role) ? resource.adminsCanEnter : true;
}

/**
 * Seeing a live event (EVENTS.md §2): its club must be visible; one for the club's members
 * stays with them (and platform admins), one for all users is seen by whoever sees the
 * club, visitors included.
 */
function liveEventVisible(actor: Actor | null, resource: LiveEventResource): boolean {
  if (!clubVisible(actor, resource.club)) return false;
  if (resource.audience === 'all_users') return true;
  return resource.club.viewerRole !== null || actor?.platformRole === 'admin';
}

/**
 * Joining a live event: the club is active and the person not banned from it; members
 * always, others when it is for all users and the club is public (as competitions).
 */
function canJoin(resource: LiveEventResource): boolean {
  const { club } = resource;
  if (club.deleted || club.status !== 'active' || resource.viewerBanned) return false;
  if (club.viewerRole !== null) return true;
  return resource.audience === 'all_users' && club.visibility === 'public';
}

/**
 * Voting on the stage (ROADMAP 11.4): whoever still sees the event and is not banned from
 * its club; the service adds that they joined and sent a work, and not for their own.
 */
function canVote(actor: Actor, resource: LiveEventResource): boolean {
  if (resource.club.deleted || resource.viewerBanned) return false;
  return liveEventVisible(actor, resource);
}

function canOnPlatform(actor: Actor, action: PlatformAction): boolean {
  switch (action) {
    case 'club.create':
      return actor.emailVerified || actor.platformRole === 'admin';
    case 'editorial.write':
    case 'content.feature':
      return actor.platformRole === 'editor' || actor.platformRole === 'admin';
    case 'platform.moderate':
      return actor.platformRole === 'admin';
    case 'report.create':
    case 'upload.session':
    case 'push.register':
    case 'push.unregister':
      return true;
  }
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
  if (action === 'club.view' && resource.type === 'club' && !actor) {
    return clubVisible(null, resource);
  }
  if (action === 'live_event.view' && resource.type === 'live_event') {
    return liveEventVisible(actor, resource);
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

  if (action === 'push.unregister') return resource.type === 'platform';

  // Suspended and deletion-pending accounts cannot perform any write.
  if (!READ_ACTIONS.has(action) && actor.status !== 'active') return false;

  // Posts are only read through post.view (above); writing them is a club action.
  if (resource.type === 'post') return false;
  if (resource.type === 'club') return isClubAction(action) && canInClub(actor, action, resource);
  if (resource.type === 'competition') return action === 'competition.enter' && canEnter(resource);
  if (resource.type === 'live_event') {
    if (action === 'live_event.join') return canJoin(resource);
    return action === 'live_event.vote' && canVote(actor, resource);
  }
  if (resource.type === 'platform') {
    return isPlatformAction(action) && canOnPlatform(actor, action);
  }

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

function isClubAction(action: Action): action is ClubAction {
  return action.startsWith('club.') && action !== 'club.create';
}

function isPlatformAction(action: Action): action is PlatformAction {
  return (
    action === 'club.create' ||
    action === 'editorial.write' ||
    action === 'content.feature' ||
    action === 'platform.moderate' ||
    action === 'report.create' ||
    action === 'upload.session' ||
    action === 'push.register' ||
    action === 'push.unregister'
  );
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
