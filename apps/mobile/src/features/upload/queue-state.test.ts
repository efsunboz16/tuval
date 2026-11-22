import type { ArtworkUpload } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import {
  applyEvent,
  classifyStatus,
  newItem,
  nextAction,
  retryDelayMs,
  retryNow,
  type QueueItem,
} from './queue-state';

const now = new Date('2026-11-22T10:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);

const ticket = (expiresAt: Date): ArtworkUpload => ({
  key: 'uploads/u/artwork/a',
  url: 'https://storage.example/put',
  method: 'PUT',
  headers: { 'Content-Type': 'image/jpeg' },
  expiresAt: expiresAt.toISOString(),
});

const fresh = (): QueueItem =>
  newItem({
    id: 'local-1',
    ownerId: 'user-1',
    fileName: 'local-1.jpg',
    draft: {
      title: 'Gece Manzarası',
      medium: 'suluboya',
      file: { mime: 'image/jpeg', bytes: 10, width: 3, height: 4, sha256: 'a'.repeat(64) },
    },
    now,
  });

const drafted = (expiresAt = later(10 * 60_000)) =>
  applyEvent(
    fresh(),
    { type: 'drafted', artworkId: 'art-1', slug: 'gece-k3f9', upload: ticket(expiresAt) },
    now,
  );

describe('the happy path', () => {
  it('goes draft → put → complete → done', () => {
    expect(nextAction(fresh(), now)).toBe('createDraft');
    const item = drafted();
    expect(item.step).toBe('put');
    expect(nextAction(item, now)).toBe('put');
    const put = applyEvent(item, { type: 'put' }, now);
    expect(nextAction(put, now)).toBe('complete');
    const done = applyEvent(put, { type: 'completed' }, now);
    expect(done.step).toBe('done');
    expect(nextAction(done, now)).toBeNull();
  });
});

describe('resuming later', () => {
  it('signs the URL again when it has (nearly) run out before uploading', () => {
    const item = drafted(later(10 * 60_000));
    expect(nextAction(item, later(8 * 60_000))).toBe('put');
    expect(nextAction(item, later(9 * 60_000))).toBe('renewUrl');
    const renewed = applyEvent(
      item,
      { type: 'renewed', upload: ticket(later(20 * 60_000)) },
      later(9 * 60_000),
    );
    expect(nextAction(renewed, later(10 * 60_000))).toBe('put');
  });

  it("goes by the phone's clock, not the server's expiresAt", () => {
    // A phone 15 minutes ahead: the server's expiresAt is already behind it.
    expect(nextAction(drafted(new Date(now.getTime() - 5 * 60_000)), now)).toBe('put');
  });

  it('waits out the back-off, which doubles up to five minutes', () => {
    const item = applyEvent(fresh(), { type: 'retry', error: 'network' }, now);
    expect(item.error).toBe('network');
    expect(nextAction(item, later(4_000))).toBeNull();
    expect(nextAction(item, later(5_000))).toBe('createDraft');
    expect([1, 2, 3, 10].map(retryDelayMs)).toEqual([5_000, 10_000, 20_000, 300_000]);
  });

  it('uploads again when complete finds nothing stored', () => {
    const put = applyEvent(drafted(), { type: 'put' }, now);
    const missing = applyEvent(put, { type: 'missing' }, now);
    expect(missing.step).toBe('put');
    expect(nextAction(missing, later(60_000))).toBe('renewUrl');
  });
});

describe('failures', () => {
  it('stops on a final answer; retrying starts over with a new draft', () => {
    const failed = applyEvent(drafted(), { type: 'fail', error: 'invalid' }, now);
    expect(nextAction(failed, later(3_600_000))).toBeNull();
    const again = retryNow(failed);
    expect(again).toMatchObject({
      step: 'draft',
      artworkId: null,
      upload: null,
      uploadUntil: null,
      error: null,
    });
  });

  it('sends the work without the web connection once that has ended', () => {
    const connected: QueueItem = {
      ...fresh(),
      draft: { ...fresh().draft, uploadSessionId: 's-1' },
    };
    const alone = applyEvent(connected, { type: 'sessionEnded' }, now);
    expect(alone.draft.uploadSessionId).toBeUndefined();
    expect(nextAction(alone, now)).toBe('createDraft');
    expect(applyEvent(fresh(), { type: 'sessionEnded' }, now).step).toBe('failed');
  });

  it('lets the artist skip the wait', () => {
    const waiting = applyEvent(fresh(), { type: 'retry', error: 'server' }, now);
    expect(nextAction(retryNow(waiting), now)).toBe('createDraft');
  });

  it.each([
    [401, 'createDraft', null, { type: 'retry', error: 'signedOut' }],
    [503, 'complete', null, { type: 'retry', error: 'server' }],
    [403, 'put', null, { type: 'urlRejected' }],
    [404, 'complete', 'UPLOAD_NOT_FOUND', { type: 'missing' }],
    [422, 'complete', 'UPLOAD_INVALID', { type: 'fail', error: 'invalid' }],
    [404, 'renewUrl', 'NOT_FOUND', { type: 'fail', error: 'gone' }],
    [409, 'renewUrl', 'CONFLICT', { type: 'fail', error: 'expired' }],
    [400, 'createDraft', 'VALIDATION_FAILED', { type: 'fail', error: 'rejected' }],
    [410, 'createDraft', 'UPLOAD_SESSION_EXPIRED', { type: 'sessionEnded' }],
    [409, 'createDraft', 'CONFLICT', { type: 'sessionEnded' }],
  ] as const)('reads HTTP %i on %s (%s)', (status, action, code, event) => {
    expect(classifyStatus(status, action, code)).toEqual(event);
  });
});
