// The upload queue's rules, apart from files and the network so they can be tested in Node.
// One item is one artwork on its way: draft → PUT the image → complete → done.
import type { ArtworkUpload, artworkDraftSchema } from '@tuval/shared';
import type { z } from 'zod';

/** What POST /artworks/drafts takes, as it is kept on disk until it has been sent. */
export type DraftBody = z.input<typeof artworkDraftSchema>;

export type UploadStep = 'draft' | 'put' | 'complete' | 'done' | 'failed';

/** Why the last attempt did not go through; each has a line in tr.json (`upload.errors`). */
export type UploadErrorKey =
  'network' | 'server' | 'signedOut' | 'rejected' | 'invalid' | 'expired' | 'gone' | 'file';

export interface QueueItem {
  id: string;
  /** The account that made it; another account signed in on the phone does not send it. */
  ownerId: string;
  createdAt: string;
  /** The image in the app's documents folder (survives restarts, unlike the cache). */
  fileName: string;
  draft: DraftBody;
  step: UploadStep;
  artworkId: string | null;
  slug: string | null;
  upload: ArtworkUpload | null;
  /**
   * When to stop trusting `upload`, by the phone's clock: the server's `expiresAt` is in
   * the server's time, and a phone a few minutes ahead would think every URL had expired.
   */
  uploadUntil: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  error: UploadErrorKey | null;
}

export type QueueAction = 'createDraft' | 'renewUrl' | 'put' | 'complete';

export type QueueEvent =
  | { type: 'drafted'; artworkId: string; slug: string; upload: ArtworkUpload }
  | { type: 'renewed'; upload: ArtworkUpload }
  | { type: 'put' }
  | { type: 'completed' }
  /** The PUT was refused (an expired signature looks like this): sign again, then retry. */
  | { type: 'urlRejected' }
  /** complete found nothing in storage: upload again. */
  | { type: 'missing' }
  /**
   * The draft named a web connection that has ended (expired, cancelled, completed): the
   * work still goes to the portfolio, only without the connection.
   */
  | { type: 'sessionEnded' }
  | { type: 'retry'; error: UploadErrorKey }
  | { type: 'fail'; error: UploadErrorKey };

/**
 * Presigned PUTs live 10 minutes (ARCHITECTURE.md §8.3); one is used for 9 of them, from
 * when it arrived. If the server ever signs shorter, the refused PUT asks for a new one.
 */
const URL_USABLE_MS = 9 * 60_000;
const FIRST_DELAY_MS = 5_000;
const MAX_DELAY_MS = 5 * 60_000;

export function retryDelayMs(attempts: number): number {
  return Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** Math.max(0, attempts - 1));
}

export function newItem(input: {
  id: string;
  ownerId: string;
  fileName: string;
  draft: DraftBody;
  now: Date;
}): QueueItem {
  return {
    id: input.id,
    ownerId: input.ownerId,
    createdAt: input.now.toISOString(),
    fileName: input.fileName,
    draft: input.draft,
    step: 'draft',
    artworkId: null,
    slug: null,
    upload: null,
    uploadUntil: null,
    attempts: 0,
    nextAttemptAt: null,
    error: null,
  };
}

const usableUntil = (now: Date) => new Date(now.getTime() + URL_USABLE_MS).toISOString();

export function isActive(item: QueueItem): boolean {
  return item.step !== 'done' && item.step !== 'failed';
}

/** What to do with the item now, or null when it is finished or waiting out a retry. */
export function nextAction(item: QueueItem, now: Date): QueueAction | null {
  if (!isActive(item)) return null;
  if (item.nextAttemptAt && Date.parse(item.nextAttemptAt) > now.getTime()) return null;
  switch (item.step) {
    case 'draft':
      return 'createDraft';
    case 'put':
      return !item.upload || !item.uploadUntil || Date.parse(item.uploadUntil) <= now.getTime()
        ? 'renewUrl'
        : 'put';
    default:
      return 'complete';
  }
}

const progressed = (item: QueueItem, changes: Partial<QueueItem>): QueueItem => ({
  ...item,
  ...changes,
  attempts: 0,
  nextAttemptAt: null,
  error: null,
});

const backedOff = (
  item: QueueItem,
  error: UploadErrorKey,
  now: Date,
  changes: Partial<QueueItem> = {},
) => {
  const attempts = item.attempts + 1;
  return {
    ...item,
    ...changes,
    attempts,
    error,
    nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)).toISOString(),
  };
};

export function applyEvent(item: QueueItem, event: QueueEvent, now: Date): QueueItem {
  switch (event.type) {
    case 'drafted':
      return progressed(item, {
        step: 'put',
        artworkId: event.artworkId,
        slug: event.slug,
        upload: event.upload,
        uploadUntil: usableUntil(now),
      });
    case 'renewed':
      return { ...item, upload: event.upload, uploadUntil: usableUntil(now) };
    case 'put':
      return progressed(item, { step: 'complete' });
    case 'completed':
      return progressed(item, { step: 'done' });
    case 'urlRejected':
      return backedOff(item, 'server', now, { upload: null, uploadUntil: null });
    case 'missing':
      return backedOff(item, 'server', now, { step: 'put', upload: null, uploadUntil: null });
    case 'sessionEnded': {
      if (!item.draft.uploadSessionId)
        return { ...item, step: 'failed', error: 'expired', nextAttemptAt: null };
      const { uploadSessionId: _ended, ...draft } = item.draft;
      return progressed(item, { draft });
    }
    case 'retry':
      return backedOff(item, event.error, now);
    case 'fail':
      return { ...item, step: 'failed', error: event.error, nextAttemptAt: null };
  }
}

/**
 * The artist pressed "Tekrar dene". A waiting item goes now; a failed one starts over with
 * a new draft (the old one, if any, is failed or will be by the nightly cleanup).
 */
export function retryNow(item: QueueItem): QueueItem {
  if (item.step === 'done') return item;
  if (item.step === 'failed') {
    return progressed(item, {
      step: 'draft',
      artworkId: null,
      slug: null,
      upload: null,
      uploadUntil: null,
    });
  }
  return { ...item, nextAttemptAt: null };
}

/** How an HTTP answer counts: worth another try later, or final for this attempt. */
export function classifyStatus(
  status: number,
  action: QueueAction,
  code: string | null,
): QueueEvent {
  if (status === 401) return { type: 'retry', error: 'signedOut' };
  if (status === 429 || status >= 500) return { type: 'retry', error: 'server' };
  if (action === 'put') return { type: 'urlRejected' };
  if (code === 'UPLOAD_NOT_FOUND') return { type: 'missing' };
  // A draft is refused this way only for its uploadSessionId (ARCHITECTURE.md §5.5).
  if (action === 'createDraft' && [404, 409, 410].includes(status)) return { type: 'sessionEnded' };
  if (code === 'UPLOAD_INVALID') return { type: 'fail', error: 'invalid' };
  if (status === 404) return { type: 'fail', error: 'gone' };
  if (status === 409 || status === 410) return { type: 'fail', error: 'expired' };
  return { type: 'fail', error: 'rejected' };
}
