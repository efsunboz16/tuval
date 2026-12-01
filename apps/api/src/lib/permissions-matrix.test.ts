import type { ClubRole } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { testActor } from '../test/app';
import {
  can,
  type Action,
  type ClubResource,
  type CompetitionResource,
  type LiveEventResource,
  type Resource,
} from './permissions';
import type { Actor } from './session';

/**
 * ARCHITECTURE.md §6, cell by cell (Phase 6 prompt). Each row lists who may, in the
 * matrix's columns: visitor, user, club member, editor, admin, owner, platform editor,
 * platform admin. Club roles are held by ordinary users; platform roles by people
 * outside the club.
 */

const COLUMNS = [
  'visitor',
  'user',
  'member',
  'editor',
  'admin',
  'owner',
  'platformEditor',
  'platformAdmin',
] as const;
type Column = (typeof COLUMNS)[number];

const CLUB_ROLE: Partial<Record<Column, ClubRole>> = {
  member: 'member',
  editor: 'editor',
  admin: 'admin',
  owner: 'owner',
};

function actorFor(column: Column): Actor | null {
  if (column === 'visitor') return null;
  if (column === 'platformEditor') return testActor({ platformRole: 'editor' });
  if (column === 'platformAdmin') return testActor({ platformRole: 'admin' });
  return testActor();
}

const club = (column: Column, overrides: Partial<ClubResource> = {}): ClubResource => ({
  type: 'club',
  status: 'active',
  visibility: 'public',
  deleted: false,
  viewerRole: CLUB_ROLE[column] ?? null,
  ...overrides,
});

const competition = (
  column: Column,
  overrides: Partial<Omit<CompetitionResource, 'type' | 'club'>> = {},
): CompetitionResource => {
  const { type: _type, target: _target, ...facts } = club(column);
  return {
    type: 'competition',
    club: facts,
    eligibility: 'club_members',
    adminsCanEnter: false,
    viewerIsJudge: false,
    ...overrides,
  };
};

const liveEvent = (
  column: Column,
  overrides: Partial<Omit<LiveEventResource, 'type' | 'club'>> = {},
): LiveEventResource => {
  const { type: _type, target: _target, ...facts } = club(column);
  return {
    type: 'live_event',
    club: facts,
    audience: 'club_members',
    viewerBanned: false,
    ...overrides,
  };
};

interface Row {
  label: string;
  action: Action;
  resource: (column: Column) => Resource;
  /** One mark per column: Y may, - may not. */
  marks: string;
}

const PLATFORM = () => ({ type: 'platform' }) as const;

/** The matrix, top to bottom. */
const ROWS: Row[] = [
  { label: 'view a public club', action: 'club.view', resource: club, marks: 'YYYYYYYY' },
  {
    label: 'view a private club',
    action: 'club.view',
    resource: (c) => club(c, { visibility: 'private' }),
    marks: '--YYYY-Y',
  },
  {
    label: 'view a club awaiting approval',
    action: 'club.view',
    resource: (c) => club(c, { status: 'pending' }),
    marks: '--YYYY-Y',
  },
  { label: 'create a club', action: 'club.create', resource: PLATFORM, marks: '-YYYYYYY' },
  {
    label: "see the club's members posts",
    action: 'club.posts.view-members',
    resource: club,
    marks: '--YYYY-Y',
  },
  { label: 'see the member list', action: 'club.members.view', resource: club, marks: '--YYYY-Y' },
  {
    label: 'add own work to the club gallery',
    action: 'club.gallery.add',
    resource: club,
    marks: '--YYYY--',
  },
  {
    label: 'take others’ works out of the club gallery',
    action: 'club.gallery.moderate',
    resource: club,
    marks: '----YY--',
  },
  { label: 'write a post draft', action: 'club.post.draft', resource: club, marks: '---YYY--' },
  {
    label: 'publish or schedule a post',
    action: 'club.post.publish',
    resource: club,
    marks: '---YYY--',
  },
  { label: "hide a club's post", action: 'club.post.hide', resource: club, marks: '-------Y' },
  {
    label: 'create, judge and close competitions',
    action: 'club.competition.manage',
    resource: club,
    marks: '----YY--',
  },
  {
    label: 'enter a members-only competition',
    action: 'competition.enter',
    resource: competition,
    marks: '--YY----',
  },
  {
    label: 'enter a competition open to all users',
    action: 'competition.enter',
    resource: (c) => competition(c, { eligibility: 'all_users' }),
    marks: '-YYY--YY',
  },
  {
    label: 'enter a competition that lets admins enter',
    action: 'competition.enter',
    resource: (c) => competition(c, { adminsCanEnter: true }),
    marks: '--YYYY--',
  },
  {
    label: 'enter a competition one judges',
    action: 'competition.enter',
    resource: (c) => competition(c, { viewerIsJudge: true, adminsCanEnter: true }),
    marks: '--------',
  },
  {
    label: 'create, run and cancel live events',
    action: 'club.live_event.manage',
    resource: club,
    marks: '----YY--',
  },
  {
    label: "see a live event for the club's members",
    action: 'live_event.view',
    resource: liveEvent,
    marks: '--YYYY-Y',
  },
  {
    label: 'see a live event for all users',
    action: 'live_event.view',
    resource: (c) => liveEvent(c, { audience: 'all_users' }),
    marks: 'YYYYYYYY',
  },
  {
    label: "join a live event for the club's members",
    action: 'live_event.join',
    resource: liveEvent,
    marks: '--YYYY--',
  },
  {
    label: 'join a live event for all users',
    action: 'live_event.join',
    resource: (c) => liveEvent(c, { audience: 'all_users' }),
    marks: '-YYYYYYY',
  },
  {
    label: "vote in a live event for the club's members",
    action: 'live_event.vote',
    resource: liveEvent,
    marks: '--YYYY-Y',
  },
  {
    label: 'vote in a live event for all users',
    action: 'live_event.vote',
    resource: (c) => liveEvent(c, { audience: 'all_users' }),
    marks: '-YYYYYYY',
  },
  {
    label: 'create or revoke invite links',
    action: 'club.invite.manage',
    resource: club,
    marks: '----YY--',
  },
  {
    label: 'answer requests to join',
    action: 'club.requests.review',
    resource: club,
    marks: '----YY--',
  },
  {
    label: 'remove a member',
    action: 'club.member.manage',
    resource: (c) => club(c, { target: { role: 'member' } }),
    marks: '----YY--',
  },
  {
    label: 'make an editor of a member',
    action: 'club.member.manage',
    resource: (c) => club(c, { target: { role: 'member', nextRole: 'editor' } }),
    marks: '----YY--',
  },
  {
    label: 'make an admin of a member',
    action: 'club.member.manage',
    resource: (c) => club(c, { target: { role: 'member', nextRole: 'admin' } }),
    marks: '-----Y--',
  },
  {
    label: 'remove an admin',
    action: 'club.member.manage',
    resource: (c) => club(c, { target: { role: 'admin' } }),
    marks: '-----Y--',
  },
  {
    label: 'remove the owner',
    action: 'club.member.manage',
    resource: (c) => club(c, { target: { role: 'owner' } }),
    marks: '--------',
  },
  {
    label: 'make someone owner other than by transfer',
    action: 'club.member.manage',
    resource: (c) => club(c, { target: { role: 'admin', nextRole: 'owner' } }),
    marks: '--------',
  },
  { label: "change the club's settings", action: 'club.update', resource: club, marks: '----YY--' },
  { label: 'delete the club', action: 'club.delete', resource: club, marks: '-----Y--' },
  { label: 'hand over ownership', action: 'club.transfer', resource: club, marks: '-----Y--' },
  { label: 'leave the club', action: 'club.leave', resource: club, marks: '--YYY---' },
  { label: 'join through an invite link', action: 'club.join', resource: club, marks: '-Y----YY' },
  {
    label: 'join a private club through an invite link',
    action: 'club.join',
    resource: (c) => club(c, { visibility: 'private', status: 'pending' }),
    marks: '-Y----YY',
  },
  {
    label: 'approve, verify or suspend a club',
    action: 'club.moderate',
    resource: club,
    marks: '-------Y',
  },
  { label: 'write editorials', action: 'editorial.write', resource: PLATFORM, marks: '------YY' },
  {
    label: 'choose works and posts for the seçki',
    action: 'content.feature',
    resource: PLATFORM,
    marks: '------YY',
  },
  {
    label: 'review reports, hide content, suspend users',
    action: 'platform.moderate',
    resource: PLATFORM,
    marks: '-------Y',
  },
  { label: 'report content', action: 'report.create', resource: PLATFORM, marks: '-YYYYYYY' },
  {
    label: 'upload through a QR session',
    action: 'upload.session',
    resource: PLATFORM,
    marks: '-YYYYYYY',
  },
  {
    label: 'receive pushes on a device',
    action: 'push.register',
    resource: PLATFORM,
    marks: '-YYYYYYY',
  },
  {
    label: 'stop pushes on a device',
    action: 'push.unregister',
    resource: PLATFORM,
    marks: '-YYYYYYY',
  },
];

describe('the §6 matrix', () => {
  const cells = ROWS.flatMap((row) =>
    COLUMNS.map((column, index) => ({
      ...row,
      column,
      allowed: row.marks[index] === 'Y',
    })),
  );

  it('has a mark for every column of every row', () => {
    for (const row of ROWS) expect(row.marks, row.label).toMatch(/^[Y-]{8}$/);
  });

  it.each(cells)('$label — $column: $allowed', ({ action, resource, column, allowed }) => {
    expect(can(actorFor(column), action, resource(column))).toBe(allowed);
  });
});

describe('club rules around the matrix', () => {
  const owner = testActor();

  it('creating a club needs a verified email, except for platform admins', () => {
    expect(can(testActor({ emailVerified: false }), 'club.create', PLATFORM())).toBe(false);
    expect(
      can(testActor({ emailVerified: false, platformRole: 'admin' }), 'club.create', PLATFORM()),
    ).toBe(true);
  });

  it('a suspended club still shows to its members, takes no writes, and lets them leave', () => {
    const suspended = (role: ClubRole) => club('owner', { status: 'suspended', viewerRole: role });
    expect(can(owner, 'club.view', suspended('member'))).toBe(true);
    const outsider = club('user', { status: 'suspended' });
    expect(can(null, 'club.view', outsider)).toBe(false);
    expect(can(owner, 'club.view', outsider)).toBe(false);
    for (const action of [
      'club.update',
      'club.delete',
      'club.transfer',
      'club.post.publish',
      'club.invite.manage',
      'club.requests.review',
      'club.gallery.add',
      'club.gallery.moderate',
    ] as const) {
      expect(can(owner, action, suspended('owner')), action).toBe(false);
    }
    expect(can(owner, 'club.join', outsider)).toBe(false);
    expect(can(owner, 'club.leave', suspended('member'))).toBe(true);
    expect(can(testActor({ platformRole: 'admin' }), 'club.moderate', suspended('member'))).toBe(
      true,
    );
  });

  it('a club awaiting approval is run by its people as usual', () => {
    const pending = club('owner', { status: 'pending' });
    expect(can(owner, 'club.update', pending)).toBe(true);
    expect(can(owner, 'club.invite.manage', pending)).toBe(true);
  });

  it('no competition is entered in a club that is not active', () => {
    const resource = competition('member');
    expect(
      can(owner, 'competition.enter', {
        ...resource,
        club: { ...resource.club, status: 'pending' },
      }),
    ).toBe(false);
  });

  it('a private club keeps its competitions to members, whatever the eligibility', () => {
    const resource = competition('user', { eligibility: 'all_users' });
    expect(
      can(owner, 'competition.enter', {
        ...resource,
        club: { ...resource.club, visibility: 'private' },
      }),
    ).toBe(false);
  });

  it('a live event for all users in a private club stays with its members', () => {
    const resource = liveEvent('user', { audience: 'all_users' });
    const hidden = { ...resource, club: { ...resource.club, visibility: 'private' as const } };
    expect(can(owner, 'live_event.view', hidden)).toBe(false);
    expect(can(owner, 'live_event.join', hidden)).toBe(false);
    const member = liveEvent('member', { audience: 'all_users' });
    expect(
      can(owner, 'live_event.join', { ...member, club: { ...member.club, visibility: 'private' } }),
    ).toBe(true);
  });

  it('nobody joins a live event of a club that is not active, or from which they are banned', () => {
    const resource = liveEvent('member', { audience: 'all_users' });
    for (const status of ['pending', 'suspended'] as const) {
      expect(
        can(owner, 'live_event.join', { ...resource, club: { ...resource.club, status } }),
        status,
      ).toBe(false);
    }
    const banned = liveEvent('user', { audience: 'all_users', viewerBanned: true });
    expect(can(owner, 'live_event.view', banned)).toBe(true);
    expect(can(owner, 'live_event.join', banned)).toBe(false);
    expect(can(owner, 'live_event.vote', banned)).toBe(false);
  });

  it('suspended and deletion-pending accounts see live events but do not join or vote', () => {
    for (const status of ['suspended', 'pending_deletion'] as const) {
      const actor = testActor({ status });
      expect(can(actor, 'live_event.view', liveEvent('member')), status).toBe(true);
      expect(can(actor, 'live_event.join', liveEvent('member')), status).toBe(false);
      expect(can(actor, 'live_event.vote', liveEvent('member')), status).toBe(false);
    }
  });

  it('a deleted club is gone for everyone, platform admins included', () => {
    const deleted = club('owner', { deleted: true });
    for (const action of ['club.view', 'club.update', 'club.leave', 'club.moderate'] as const) {
      expect(can(owner, action, deleted), action).toBe(false);
      expect(can(testActor({ platformRole: 'admin' }), action, deleted), action).toBe(false);
    }
  });

  describe.each(['suspended', 'pending_deletion'] as const)('a %s account', (status) => {
    const actor = testActor({ status });

    it('still sees its clubs but writes nothing in them', () => {
      expect(can(actor, 'club.view', club('owner', { visibility: 'private' }))).toBe(true);
      for (const action of ['club.update', 'club.leave', 'club.gallery.add'] as const) {
        expect(can(actor, action, club('owner')), action).toBe(false);
      }
      expect(can(actor, 'club.create', PLATFORM())).toBe(false);
    });

    it('cannot add a device for pushes but can always take one off', () => {
      expect(can(actor, 'push.register', PLATFORM())).toBe(false);
      expect(can(actor, 'push.unregister', PLATFORM())).toBe(true);
    });
  });

  it('a club action on a club is never taken for another kind of action', () => {
    expect(can(owner, 'artwork.update', club('owner'))).toBe(false);
    expect(can(owner, 'club.update', PLATFORM())).toBe(false);
  });
});
