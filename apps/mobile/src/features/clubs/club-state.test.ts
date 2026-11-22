import { describe, expect, it } from 'vitest';

import { enterErrorOf, joinActionOf, joinErrorOf, managesClub, remainingUntil } from './club-state';

const club = (
  joinPolicy: 'open' | 'request' | 'invite_only',
  role: 'owner' | 'admin' | 'editor' | 'member' | null = null,
  joinRequest: 'pending' | null = null,
  status: 'active' | 'pending' | 'suspended' = 'active',
) => ({ joinPolicy, status, viewer: { role, joinRequest } });

describe('joinActionOf', () => {
  it('offers the way in by the club policy', () => {
    expect(joinActionOf(club('open'))).toBe('join');
    expect(joinActionOf(club('request'))).toBe('ask');
    expect(joinActionOf(club('invite_only'))).toBe('inviteOnly');
  });

  it('lets a waiting request be taken back', () => {
    expect(joinActionOf(club('request', null, 'pending'))).toBe('pending');
  });

  it('lets members leave, but not the owner', () => {
    expect(joinActionOf(club('open', 'member'))).toBe('leave');
    expect(joinActionOf(club('invite_only', 'admin'))).toBe('leave');
    expect(joinActionOf(club('open', 'owner'))).toBe('none');
  });

  it('offers nothing in a suspended club', () => {
    expect(joinActionOf(club('open', null, null, 'suspended'))).toBe('none');
    expect(joinActionOf(club('open', 'member', null, 'suspended'))).toBe('none');
  });
});

describe('managesClub', () => {
  it('is the owner and admins only', () => {
    expect(managesClub(club('open', 'owner'))).toBe(true);
    expect(managesClub(club('open', 'admin'))).toBe(true);
    expect(managesClub(club('open', 'editor'))).toBe(false);
    expect(managesClub(club('open', null))).toBe(false);
  });
});

describe('joinErrorOf', () => {
  it('reads the error code', () => {
    expect(joinErrorOf(403, 'CLUB_MEMBER_BANNED')).toBe('banned');
    expect(joinErrorOf(409, 'CLUB_JOIN_REQUEST_PENDING')).toBe('pending');
    expect(joinErrorOf(429, null)).toBe('tooMany');
    expect(joinErrorOf(500, null)).toBe('generic');
  });

  it('treats an out-of-date page as no error', () => {
    expect(joinErrorOf(409, 'CLUB_ALREADY_MEMBER')).toBeNull();
    expect(joinErrorOf(404, null)).toBeNull();
  });
});

describe('enterErrorOf', () => {
  it('maps the competition codes', () => {
    expect(enterErrorOf('COMPETITION_ENTRY_LIMIT')).toBe('limit');
    expect(enterErrorOf('COMPETITION_CLOSED')).toBe('closed');
    expect(enterErrorOf('COMPETITION_ARTWORK_NOT_ELIGIBLE')).toBe('notEligible');
    expect(enterErrorOf(null)).toBe('generic');
  });
});

describe('remainingUntil', () => {
  const now = new Date('2026-11-22T12:00:00Z');

  it('splits the time left into days, hours and minutes', () => {
    expect(remainingUntil('2026-11-24T15:30:59Z', now)).toEqual({ days: 2, hours: 3, minutes: 30 });
  });

  it('is null once the deadline has passed', () => {
    expect(remainingUntil('2026-11-22T12:00:00Z', now)).toBeNull();
    expect(remainingUntil('2026-11-20T12:00:00Z', now)).toBeNull();
  });
});
