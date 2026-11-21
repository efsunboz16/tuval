import { describe, expect, it } from 'vitest';

import { sessionStatus, type SessionInputs } from './session-state';

const signedIn: SessionInputs = {
  sessionPending: false,
  userId: 'u1',
  me: { onboarded: true },
  rememberedOnboardedUserId: null,
};

describe('sessionStatus', () => {
  it('waits for the stored session, then sends a newcomer to the welcome screens', () => {
    expect(sessionStatus({ ...signedIn, userId: null, sessionPending: true })).toBe('loading');
    expect(sessionStatus({ ...signedIn, userId: null })).toBe('signedOut');
  });

  it('waits for /me and gates the app on the welcome step', () => {
    expect(sessionStatus({ ...signedIn, me: 'loading' })).toBe('loading');
    expect(sessionStatus({ ...signedIn, me: { onboarded: false } })).toBe('welcome');
    expect(sessionStatus(signedIn)).toBe('ready');
  });

  it('keeps a known account in the app offline, but not anyone else', () => {
    expect(sessionStatus({ ...signedIn, me: 'failed', rememberedOnboardedUserId: 'u1' })).toBe(
      'ready',
    );
    expect(sessionStatus({ ...signedIn, me: 'failed', rememberedOnboardedUserId: 'u2' })).toBe(
      'unreachable',
    );
    expect(sessionStatus({ ...signedIn, me: 'failed' })).toBe('unreachable');
  });
});
