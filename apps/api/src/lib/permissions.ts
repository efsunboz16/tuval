import { AppError } from './errors';
import type { Actor } from './session';

/**
 * Authorisation matrix (ARCHITECTURE.md §6) as a pure function.
 * Every service function calls `assertCan` before touching data; the UI hiding a
 * button is never the check. Club and editorial rows are added with their features.
 */

export type Action = 'profile.view' | 'profile.read' | 'profile.update' | 'username.change';

export interface Resource {
  type: 'profile';
  ownerId: string;
  /** Needed for `profile.view`: whether the owner has made the portfolio public. */
  published?: boolean;
  /** Needed for `profile.view`: suspended owners are hidden from everyone else. */
  ownerActive?: boolean;
}

/** Actions that only read; allowed for suspended accounts so they can still see their data. */
const READ_ACTIONS: ReadonlySet<Action> = new Set(['profile.read']);

export function can(actor: Actor | null, action: Action, resource: Resource): boolean {
  // The one action open to visitors: looking at a public profile. Owners always see their own.
  if (action === 'profile.view') {
    if (actor?.userId === resource.ownerId) return true;
    return resource.published === true && resource.ownerActive === true;
  }

  if (!actor) return false;

  // Suspended and deletion-pending accounts cannot perform any write.
  if (!READ_ACTIONS.has(action) && actor.status !== 'active') return false;

  switch (action) {
    case 'profile.read':
    case 'profile.update':
    case 'username.change':
      return resource.ownerId === actor.userId;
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
