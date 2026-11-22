import type { PgBoss } from 'pg-boss';

/**
 * Background jobs (ARCHITECTURE.md §8.3). Services only enqueue; the worker
 * (`jobs/worker.ts`) runs them. Payloads carry ids, never file bytes or personal data.
 */
export interface JobPayloads {
  /** Turn an uploaded original into variants, thumbhash and palette. */
  'artwork.process': { artworkId: string };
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
}

export type JobName = keyof JobPayloads;

export const JOB_NAMES = [
  'artwork.process',
  'artwork.move-assets',
  'artwork.delete-assets',
  'cleanup.orphan-uploads',
  'post.publish',
  'posts.sweep-scheduled',
  'competitions.sweep-deadlines',
  'cleanup.expired-sessions',
  'notifications.send-push',
] as const satisfies readonly JobName[];

/**
 * Three attempts in all (§8.3 step 5): the first run and two retries, 30 s then about 60 s
 * apart. A job that is still running after 10 minutes is considered lost and retried.
 */
export const JOB_RETRY = {
  retryLimit: 2,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 600,
  expireInSeconds: 600,
} as const;

export interface SendOptions {
  /** Not before this moment. */
  startAfter?: Date;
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
      await boss.send(name, data, options.startAfter ? { startAfter: options.startAfter } : {});
    },
  };
}
