import { describe, expect, it } from 'vitest';

import { testActor } from '../test/app';
import type { AppError } from './errors';
import { assertCan, can, type Action, type PostResource } from './permissions';

const me = testActor();
const ownProfile = { type: 'profile', ownerId: me.userId } as const;
const otherProfile = { type: 'profile', ownerId: '019a8f2e-0000-7000-8000-000000000001' } as const;

const ALL_ACTIONS: Action[] = [
  'profile.read',
  'profile.update',
  'username.change',
  'portfolio.update',
  'account.delete',
];
const WRITE_ACTIONS: Action[] = [
  'profile.update',
  'username.change',
  'portfolio.update',
  'account.delete',
];

describe('can', () => {
  it.each(ALL_ACTIONS)('denies visitors: %s', (action) => {
    expect(can(null, action, ownProfile)).toBe(false);
  });

  it.each(ALL_ACTIONS)('allows an active user on their own profile: %s', (action) => {
    expect(can(me, action, ownProfile)).toBe(true);
  });

  it.each(ALL_ACTIONS)("denies acting on someone else's profile: %s", (action) => {
    expect(can(me, action, otherProfile)).toBe(false);
  });

  it.each(ALL_ACTIONS)('gives platform admins no shortcut into other profiles: %s', (action) => {
    expect(can(testActor({ platformRole: 'admin' }), action, otherProfile)).toBe(false);
  });

  describe.each(['suspended', 'pending_deletion'] as const)('%s account', (status) => {
    const actor = testActor({ status });

    it('may still read its own profile', () => {
      expect(can(actor, 'profile.read', ownProfile)).toBe(true);
    });

    it.each(WRITE_ACTIONS)('may not write: %s', (action) => {
      expect(can(actor, action, ownProfile)).toBe(false);
    });
  });
});

describe('account.restore (taking a deletion request back)', () => {
  it('is the one write a deletion-pending account makes, on its own account only', () => {
    const pending = testActor({ status: 'pending_deletion' });
    expect(can(pending, 'account.restore', ownProfile)).toBe(true);
    expect(can(pending, 'account.restore', otherProfile)).toBe(false);
  });

  it('is not open to active or suspended accounts, or to visitors', () => {
    expect(can(me, 'account.restore', ownProfile)).toBe(false);
    expect(can(testActor({ status: 'suspended' }), 'account.restore', ownProfile)).toBe(false);
    expect(can(null, 'account.restore', ownProfile)).toBe(false);
  });
});

describe('assertCan', () => {
  it('passes silently when allowed', () => {
    expect(() => assertCan(me, 'profile.update', ownProfile)).not.toThrow();
  });

  it('throws UNAUTHENTICATED without an actor', () => {
    expect(() => assertCan(null, 'profile.read', ownProfile)).toThrow(
      expect.objectContaining({ code: 'UNAUTHENTICATED' }) as AppError,
    );
  });

  it('throws FORBIDDEN, naming the action, when not allowed', () => {
    expect(() => assertCan(me, 'profile.update', otherProfile)).toThrow(
      expect.objectContaining({
        code: 'FORBIDDEN',
        details: { action: 'profile.update' },
      }) as AppError,
    );
  });
});

describe('profile.view', () => {
  const published = { ...otherProfile, published: true, ownerActive: true };

  it('lets anyone, signed in or not, see a published profile of an active artist', () => {
    expect(can(null, 'profile.view', published)).toBe(true);
    expect(can(me, 'profile.view', published)).toBe(true);
    expect(can(testActor({ status: 'suspended' }), 'profile.view', published)).toBe(true);
  });

  it.each([
    ['unpublished', { ...otherProfile, published: false, ownerActive: true }],
    ['of a suspended artist', { ...otherProfile, published: true, ownerActive: false }],
    ['with unknown visibility', otherProfile],
  ])('hides a profile that is %s from everyone else', (_label, resource) => {
    expect(can(null, 'profile.view', resource)).toBe(false);
    expect(can(me, 'profile.view', resource)).toBe(false);
    expect(can(testActor({ platformRole: 'admin' }), 'profile.view', resource)).toBe(false);
  });

  it('always lets owners see their own profile', () => {
    expect(can(me, 'profile.view', { ...ownProfile, published: false, ownerActive: true })).toBe(
      true,
    );
  });
});

describe('artworks (ARCHITECTURE.md §6: own artworks; public ones for everyone)', () => {
  const other = testActor({ userId: '019a8f2e-0000-7000-8000-000000000002' });
  // A platform admin who is not the artist.
  const admin = testActor({
    userId: '019a8f2e-0000-7000-8000-000000000003',
    platformRole: 'admin',
  });
  const shown = {
    type: 'artwork',
    ownerId: me.userId,
    visibility: 'profile',
    status: 'ready',
    deleted: false,
    ownerPublic: true,
  } as const;

  it('shows a ready, non-private work of a public portfolio to visitors and other users', () => {
    for (const visibility of ['profile', 'public'] as const) {
      expect(can(null, 'artwork.view', { ...shown, visibility })).toBe(true);
      expect(can(other, 'artwork.view', { ...shown, visibility })).toBe(true);
    }
  });

  it.each([
    ['private', { visibility: 'private' }],
    ['still processing', { status: 'processing' }],
    ['failed', { status: 'failed' }],
    ['deleted', { deleted: true }],
    ['portfolio not public or owner suspended', { ownerPublic: false }],
  ] as const)('hides a work that is %s from everyone else', (_, change) => {
    expect(can(null, 'artwork.view', { ...shown, ...change })).toBe(false);
    expect(can(other, 'artwork.view', { ...shown, ...change })).toBe(false);
    expect(can(admin, 'artwork.view', { ...shown, ...change })).toBe(false);
  });

  it('lets owners see their own work in any state, except once deleted', () => {
    expect(can(me, 'artwork.view', { ...shown, visibility: 'private', status: 'uploading' })).toBe(
      true,
    );
    expect(can(me, 'artwork.view', { ...shown, deleted: true })).toBe(false);
  });

  it('lets only the owner create, edit and delete', () => {
    for (const action of ['artwork.create', 'artwork.update', 'artwork.delete'] as const) {
      expect(can(me, action, shown), action).toBe(true);
      expect(can(other, action, shown), action).toBe(false);
      expect(can(null, action, shown), action).toBe(false);
      expect(can(admin, action, shown)).toBe(false);
    }
    expect(can(me, 'artwork.update', { ...shown, deleted: true })).toBe(false);
  });

  it('lets signed-in users like works they can see, but not their own', () => {
    expect(can(other, 'artwork.like', shown)).toBe(true);
    expect(can(me, 'artwork.like', shown)).toBe(false);
    expect(can(null, 'artwork.like', shown)).toBe(false);
    expect(can(other, 'artwork.like', { ...shown, visibility: 'private' })).toBe(false);
  });

  it.each(['suspended', 'pending_deletion'] as const)('a %s account cannot write', (status) => {
    const actor = testActor({ status });
    for (const action of ['artwork.create', 'artwork.update', 'artwork.delete'] as const) {
      expect(can(actor, action, shown), action).toBe(false);
    }
    expect(can(testActor({ ...other, status }), 'artwork.like', shown)).toBe(false);
  });

  it('lets owners list their own works, also while suspended, and nobody else', () => {
    const own = { type: 'artwork', ownerId: me.userId } as const;
    expect(can(me, 'artwork.list-own', own)).toBe(true);
    expect(can(testActor({ status: 'suspended' }), 'artwork.list-own', own)).toBe(true);
    expect(can(other, 'artwork.list-own', own)).toBe(false);
    expect(can(null, 'artwork.list-own', own)).toBe(false);
  });

  it('never mixes resource types', () => {
    expect(can(me, 'artwork.update', ownProfile)).toBe(false);
    expect(can(me, 'profile.update', shown)).toBe(false);
  });
});

describe('post.view (ARCHITECTURE.md §6: public magazine; members posts for members)', () => {
  const yesterday = new Date(Date.now() - 86_400_000);
  const editorial: PostResource = {
    type: 'post',
    clubId: null,
    visibility: 'public',
    status: 'published',
    publishedAt: yesterday,
    deleted: false,
  };
  const clubPost: PostResource = {
    ...editorial,
    clubId: '019a8f2e-0000-7000-8000-0000000000c1',
    clubActive: true,
    clubPublic: true,
    viewerIsMember: false,
  };
  const membersPost: PostResource = { ...clubPost, visibility: 'members' };
  const user = testActor();
  const admin = testActor({ platformRole: 'admin' });
  const editor = testActor({ platformRole: 'editor' });

  it('shows a published public post to everyone, visitors included', () => {
    for (const viewer of [null, user, admin]) {
      expect(can(viewer, 'post.view', editorial)).toBe(true);
      expect(can(viewer, 'post.view', clubPost)).toBe(true);
    }
  });

  it('hides drafts, scheduled, archived and deleted posts, and ones not yet due', () => {
    for (const status of ['draft', 'scheduled', 'archived'] as const) {
      expect(can(admin, 'post.view', { ...editorial, status })).toBe(false);
    }
    expect(can(admin, 'post.view', { ...editorial, deleted: true })).toBe(false);
    expect(can(user, 'post.view', { ...editorial, publishedAt: null })).toBe(false);
    const tomorrow = new Date(Date.now() + 86_400_000);
    expect(can(user, 'post.view', { ...editorial, publishedAt: tomorrow })).toBe(false);
  });

  it('hides every post of a club that is not active (pending or suspended)', () => {
    expect(can(user, 'post.view', { ...clubPost, clubActive: false })).toBe(false);
    expect(can(admin, 'post.view', { ...clubPost, clubActive: undefined })).toBe(false);
    expect(
      can(user, 'post.view', { ...membersPost, clubActive: false, viewerIsMember: true }),
    ).toBe(false);
  });

  it('shows members posts to active members and platform admins only', () => {
    const member = { ...membersPost, viewerIsMember: true };
    expect(can(user, 'post.view', member)).toBe(true);
    expect(can(admin, 'post.view', membersPost)).toBe(true);
    expect(can(null, 'post.view', membersPost)).toBe(false);
    expect(can(user, 'post.view', membersPost)).toBe(false);
    expect(can(editor, 'post.view', membersPost)).toBe(false);
    expect(can(testActor({ status: 'suspended' }), 'post.view', member)).toBe(false);
  });

  it("keeps a private club's posts to its members, even public ones", () => {
    const hidden = { ...clubPost, clubPublic: false };
    expect(can(null, 'post.view', hidden)).toBe(false);
    expect(can(user, 'post.view', hidden)).toBe(false);
    expect(can(user, 'post.view', { ...hidden, viewerIsMember: true })).toBe(true);
    expect(can(admin, 'post.view', hidden)).toBe(true);
  });

  it('never shows a members-only editorial (editorials are public by nature)', () => {
    expect(can(admin, 'post.view', { ...editorial, visibility: 'members' })).toBe(false);
  });
});
