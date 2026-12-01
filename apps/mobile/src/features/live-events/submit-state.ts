import type { DigitizeCorners } from '@tuval/shared';

import type { Quad } from '../upload/homography';

/** Why a live event's work did not go (ROADMAP 11.3); the send screen says each. */
export type SendError = 'late' | 'closed' | 'notJoined' | 'tooMany' | 'offline' | 'failed';

export class SendFailure extends Error {
  constructor(readonly reason: SendError) {
    super(`live event work not sent: ${reason}`);
    this.name = 'SendFailure';
  }
}

/** What an answer means for the person sending. */
export function sendErrorOf(status: number, code: string | null): SendError {
  if (code === 'LIVE_EVENT_SUBMISSION_LATE') return 'late';
  if (code === 'LIVE_EVENT_CLOSED') return 'closed';
  if (code === 'LIVE_EVENT_NOT_JOINED') return 'notJoined';
  if (status === 429) return 'tooMany';
  if (status >= 500) return 'offline';
  return 'failed';
}

/** The camera's corners as the warp's quad (top left, clockwise). */
export function quadOfCorners(corners: DigitizeCorners): Quad {
  const [a, b, c, d] = corners.map(([x, y]) => ({ x, y }));
  if (!a || !b || !c || !d) throw new Error('four corners expected');
  return [a, b, c, d];
}
