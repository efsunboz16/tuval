import { describe, expect, it } from 'vitest';

import { testActor } from '../test/app';
import type { AppError } from './errors';
import { assertCan, can, type Action } from './permissions';

const me = testActor();
const ownProfile = { type: 'profile', ownerId: me.userId } as const;
const otherProfile = { type: 'profile', ownerId: '019a8f2e-0000-7000-8000-000000000001' } as const;

const ALL_ACTIONS: Action[] = ['profile.read', 'profile.update', 'username.change'];
const WRITE_ACTIONS: Action[] = ['profile.update', 'username.change'];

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
