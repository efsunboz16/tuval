import {
  liveEventSubmissionSchema,
  type DigitizeCorners,
  liveEventSubmissionTicketSchema,
  type LiveEventSubmission,
} from '@tuval/shared';

import { api } from '@/lib/api';
import { errorCodeOf } from '@/lib/api-error';
import type { PreparedPhoto } from '@/lib/event-photo';
import { putToStorage, StoragePutFailed } from '@/lib/storage-put';

/** Why a work did not go; the panel says each. */
export type SendError = 'late' | 'closed' | 'notJoined' | 'tooMany' | 'offline' | 'failed';

export class SendFailure extends Error {
  constructor(readonly reason: SendError) {
    super(`live event work not sent: ${reason}`);
    this.name = 'SendFailure';
  }
}

/** What an answer means for the person sending (the same as the app's, ROADMAP 11.3). */
export function sendErrorOf(status: number, code: string | null): SendError {
  if (code === 'LIVE_EVENT_SUBMISSION_LATE') return 'late';
  if (code === 'LIVE_EVENT_CLOSED') return 'closed';
  if (code === 'LIVE_EVENT_NOT_JOINED') return 'notJoined';
  if (status === 429) return 'tooMany';
  if (status >= 500) return 'offline';
  return 'failed';
}

/** The two PUTs to storage; a failed one says why the way the panel does. */
async function put(
  target: { url: string; headers: Record<string, string> },
  body: Blob,
  onProgress: (sent: number) => void,
): Promise<void> {
  try {
    await putToStorage(target, body, onProgress);
  } catch (error) {
    throw new SendFailure(
      error instanceof StoragePutFailed && error.offline ? 'offline' : 'failed',
    );
  }
}

/**
 * Sends a live event's work from the browser (ROADMAP 11.6), the way the app does
 * (11.3): the draft with both files declared, the two PUTs to storage, then complete. The
 * live camera's corners go as a suggestion (12.2); the server finds its own when it
 * digitizes. `onProgress` gets 0–1.
 */
export async function sendEventWork(
  eventId: string,
  photo: PreparedPhoto,
  suggested: DigitizeCorners | null,
  onProgress: (share: number) => void,
): Promise<LiveEventSubmission> {
  const routes = api['live-events'][':id'];
  let begun: Response;
  try {
    begun = await routes.submissions.$post({
      param: { id: eventId },
      json: { file: photo.raw.file, preview: photo.preview.file, suggestedCorners: suggested },
    });
  } catch {
    throw new SendFailure('offline');
  }
  if (begun.status !== 201)
    throw new SendFailure(sendErrorOf(begun.status, await errorCodeOf(begun)));
  const ticket = liveEventSubmissionTicketSchema.parse(await begun.json());

  const total = photo.raw.blob.size + photo.preview.blob.size;
  const sent = { raw: 0, preview: 0 };
  const report = () => onProgress(Math.min(1, (sent.raw + sent.preview) / total));
  await Promise.all([
    put(ticket.upload, photo.raw.blob, (bytes) => {
      sent.raw = bytes;
      report();
    }),
    put(ticket.previewUpload, photo.preview.blob, (bytes) => {
      sent.preview = bytes;
      report();
    }),
  ]);

  let done: Response;
  try {
    done = await routes.submissions.complete.$post({
      param: { id: eventId },
      json: { artworkId: ticket.artworkId },
    });
  } catch {
    throw new SendFailure('offline');
  }
  if (done.status !== 200) throw new SendFailure(sendErrorOf(done.status, await errorCodeOf(done)));
  return liveEventSubmissionSchema.parse(await done.json());
}
