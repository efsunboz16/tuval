import type { PgBoss } from 'pg-boss';

/**
 * Background jobs (ARCHITECTURE.md §8.3). Services only enqueue; the worker
 * (`jobs/worker.ts`) runs them. Payloads carry ids, never file bytes or personal data.
 */
export interface JobPayloads {
  /** Turn an uploaded original into variants, thumbhash and palette. */
  'artwork.process': { artworkId: string };
  /** Run the digitizer on a raw photo (ROADMAP 9.4); `run` is the one the artist asked for. */
  'digitize.run': { artworkId: string; run: number };
  /** Visibility crossed private ↔ shown: move the variants to the matching bucket. */
  'artwork.move-assets': { artworkId: string };
  /** A soft-deleted artwork: remove its files from both buckets. */
  'artwork.delete-assets': { artworkId: string };
  /** Nightly: uploads nobody completed, and drafts stuck waiting for one. */
  'cleanup.orphan-uploads': Record<string, never>;
  /** A scheduled post's time has come (sent with `startAfter: publishAt`). */
  'post.publish': { postId: string };
  /** Every minute: scheduled posts whose time has passed, in case a `post.publish` was lost. */
  'posts.sweep-scheduled': Record<string, never>;
  /** Every minute: published competitions past their deadline go to judging (ROADMAP 6.7). */
  'competitions.sweep-deadlines': Record<string, never>;
  /** Every five minutes: QR upload sessions past their time become expired (ROADMAP 7.1). */
  'cleanup.expired-sessions': Record<string, never>;
  /** Every minute: notifications written since go out as pushes (ROADMAP 8.8). */
  'notifications.send-push': Record<string, never>;
  /** A live event's time has come: the drawing is up, or the grace (`startAfter`, 11.2). */
  'live-event.advance': { eventId: string };
  /** Every minute: live events a lost `live-event.advance` left behind. */
  'live-events.sweep': Record<string, never>;
  /** The vote has started: a push to the phones of those who sent a work (11.4). */
  'live-event.vote-push': { eventId: string };
  /** The podium stands: badges, lists, everyone who sent a work told (11.8). */
  'live-event.finished': { eventId: string };
}

export type JobName = keyof JobPayloads;

export const JOB_NAMES = [
  'artwork.process',
  'digitize.run',
  'artwork.move-assets',
  'artwork.delete-assets',
  'cleanup.orphan-uploads',
  'post.publish',
  'posts.sweep-scheduled',
  'competitions.sweep-deadlines',
  'cleanup.expired-sessions',
  'notifications.send-push',
  'live-event.advance',
  'live-events.sweep',
  'live-event.vote-push',
  'live-event.finished',
] as const satisfies readonly JobName[];

/**
 * Three attempts in all (§8.3 step 5): the first run and two retries, 30 s then about 60 s
 * apart. A job that is still running after 10 minutes is considered lost and retried.
 */
export interface RetryOptions {
  retryLimit: number;
  retryDelay: number;
  retryBackoff: boolean;
  /** Only with backoff (pg-boss refuses it otherwise). */
  retryDelayMax?: number;
  expireInSeconds: number;
}

export const JOB_RETRY = {
  retryLimit: 2,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 600,
  expireInSeconds: 600,
} as const satisfies RetryOptions;

/**
 * Queues someone is waiting on. A digitization is watched on the phone: one quick retry
 * (a busy digitizer answers 429), and a run that has not finished in two minutes is lost;
 * after that the app offers to digitize on the phone instead.
 */
const RETRY_OVERRIDES: Partial<Record<JobName, RetryOptions>> = {
  'digitize.run': {
    retryLimit: 1,
    retryDelay: 5,
    retryBackoff: false,
    expireInSeconds: 120,
  },
  // Late is useless: one quick retry, then it is dropped.
  'live-event.vote-push': {
    retryLimit: 1,
    retryDelay: 2,
    retryBackoff: false,
    expireInSeconds: 60,
  },
  // A whole room is waiting on it: retried at once, and the sweep is behind it anyway.
  'live-event.advance': {
    retryLimit: 3,
    retryDelay: 1,
    retryBackoff: false,
    expireInSeconds: 60,
  },
};

export function retryOf(name: JobName): RetryOptions {
  return RETRY_OVERRIDES[name] ?? JOB_RETRY;
}

export interface SendOptions {
  /** Not before this moment. */
  startAfter?: Date;
  /** Higher runs first in its queue (a live event's works: ROADMAP 11.3). */
  priority?: number;
}

export interface JobQueue {
  send<Name extends JobName>(
    name: Name,
    data: JobPayloads[Name],
    options?: SendOptions,
  ): Promise<void>;
}

/** Enqueues into pg-boss. The boss must be started and the queues created (`jobs/boss.ts`). */
export function createPgBossQueue(boss: PgBoss): JobQueue {
  return {
    async send(name, data, options = {}) {
      await boss.send(name, data, {
        ...(options.startAfter ? { startAfter: options.startAfter } : {}),
        ...(options.priority ? { priority: options.priority } : {}),
      });
    },
  };
}
