import { describe, expect, it } from 'vitest';

import { applyEvent, newItem, type QueueItem } from './queue-state';
import {
  claimedSession,
  completionOf,
  connectedSession,
  reusableSession,
} from './web-session-state';

const now = new Date('2026-11-22T10:00:00Z');
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const session = claimedSession({ id: 'session-1', token: 'tok', ownerId: 'user-1', now });

const item = (id: string, uploadSessionId?: string): QueueItem =>
  newItem({
    id,
    ownerId: 'user-1',
    fileName: `${id}.jpg`,
    draft: {
      title: 'Gece',
      medium: 'suluboya',
      ...(uploadSessionId ? { uploadSessionId } : {}),
      file: { mime: 'image/jpeg', bytes: 10, width: 3, height: 4, sha256: 'a'.repeat(64) },
    },
    now,
  });

const done = (id: string, artworkId: string) =>
  applyEvent(
    applyEvent(
      applyEvent(
        item(id, 'session-1'),
        {
          type: 'drafted',
          artworkId,
          slug: 's',
          upload: {
            key: 'k',
            url: 'https://x',
            method: 'PUT',
            headers: {},
            expiresAt: now.toISOString(),
          },
        },
        now,
      ),
      { type: 'put' },
      now,
    ),
    { type: 'completed' },
    now,
  );

describe('the connected session', () => {
  it('takes works for 29 minutes, for its own account only', () => {
    expect(connectedSession(session, 'user-1', later(28))).toBe(session);
    expect(connectedSession(session, 'user-1', later(29))).toBeNull();
    expect(connectedSession(session, 'user-2', now)).toBeNull();
    expect(connectedSession({ ...session, finishing: true }, 'user-1', now)).toBeNull();
  });

  it('is reused when the same code is opened again', () => {
    const finishing = { ...session, finishing: true };
    expect(reusableSession(finishing, 'tok', 'user-1', later(5))).toMatchObject({
      id: 'session-1',
      finishing: false,
    });
    expect(reusableSession(session, 'other', 'user-1', now)).toBeNull();
    expect(reusableSession(session, 'tok', 'user-2', now)).toBeNull();
    expect(reusableSession(session, 'tok', 'user-1', later(30))).toBeNull();
  });
});

describe('finishing', () => {
  const finishing = { ...session, finishing: true };

  it('waits for its works, then completes with the ones that arrived', () => {
    const failed = applyEvent(item('b', 'session-1'), { type: 'fail', error: 'invalid' }, now);
    const elsewhere = item('c');
    expect(
      completionOf(finishing, 'user-1', [done('a', 'art-a'), item('d', 'session-1')], now),
    ).toEqual({
      type: 'wait',
    });
    expect(completionOf(finishing, 'user-1', [done('a', 'art-a'), failed, elsewhere], now)).toEqual(
      {
        type: 'complete',
        artworkIds: ['art-a'],
      },
    );
  });

  it('does nothing until asked, and drops a session that has run out', () => {
    expect(completionOf(session, 'user-1', [], now)).toEqual({ type: 'none' });
    expect(completionOf(finishing, 'user-2', [], now)).toEqual({ type: 'none' });
    expect(completionOf(finishing, 'user-1', [], later(30))).toEqual({ type: 'drop' });
  });
});
