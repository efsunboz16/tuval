import type { PgBoss } from 'pg-boss';

import { JOB_NAMES, JOB_RETRY, retryOf, type JobName, type JobPayloads } from '../lib/jobs';
import { deleteArtworkAssets, moveArtworkAssets } from './artwork-assets';
import { processArtwork } from './artwork-process';
import { runDigitization } from './digitize-run';
import {
  cleanupOrphanUploads,
  EXPIRED_SESSIONS_CRON,
  expireSessions,
  ORPHAN_CLEANUP_CRON,
} from './cleanup';
import { sweepCompetitionDeadlines } from './competition-deadlines';
import type { Attempt, JobDeps, JobHandler, JobHandlers } from './context';
import {
  advanceLiveEventJob,
  announceLiveFinished,
  pushLiveVote,
  sweepLiveEvents,
} from './live-events';
import { sendPushes } from './push-send';
import { publishScheduledPost, SCHEDULED_SWEEP_CRON, sweepScheduledPosts } from './post-publish';

export const JOB_HANDLERS: JobHandlers = {
  'artwork.process': processArtwork,
  'digitize.run': runDigitization,
  'artwork.move-assets': moveArtworkAssets,
  'artwork.delete-assets': deleteArtworkAssets,
  'cleanup.orphan-uploads': cleanupOrphanUploads,
  'post.publish': publishScheduledPost,
  'posts.sweep-scheduled': sweepScheduledPosts,
  'competitions.sweep-deadlines': sweepCompetitionDeadlines,
  'cleanup.expired-sessions': expireSessions,
  'notifications.send-push': sendPushes,
  'live-event.advance': advanceLiveEventJob,
  'live-events.sweep': sweepLiveEvents,
  'live-event.vote-push': pushLiveVote,
  'live-event.finished': announceLiveFinished,
};

/**
 * A room watches these: picked up within a second of their time (EVENTS.md §8). A slide
 * that moves by the clock waits for the next poll and then the read and the send; at 1 s
 * the phones saw it 1.0 s late at p95 in the rehearsal (ROADMAP 11.7), so pg-boss's
 * quickest (0.5 s).
 */
const POLLING_SECONDS: Partial<Record<JobName, number>> = {
  'live-event.advance': 0.5,
  'live-event.vote-push': 1,
};

/** pg-boss counts retries from 0; the last attempt is the one no retry follows. */
export function attemptOf(retryCount: number, name?: JobName): Attempt {
  const { retryLimit } = name ? retryOf(name) : JOB_RETRY;
  return { number: retryCount + 1, last: retryCount >= retryLimit };
}

/** Runs one job by name. A throw makes pg-boss retry it (or fail it after the last try). */
export async function runJob<Name extends JobName>(
  deps: JobDeps,
  name: Name,
  data: JobPayloads[Name],
  attempt: Attempt,
): Promise<void> {
  const handler = JOB_HANDLERS[name] as JobHandler<Name>;
  try {
    await handler(deps, data, attempt);
  } catch (error) {
    deps.logger.error({ err: error, job: name, data, attempt: attempt.number }, 'job failed');
    throw error;
  }
}

/**
 * Subscribes to every queue and schedules the nightly cleanup and the every-minute sweep
 * of scheduled posts, competition deadlines, pushes and live events. One job at a time per
 * queue: image work is memory-heavy and the free hosting tier is small.
 */
export async function startWorker(boss: PgBoss, deps: JobDeps): Promise<void> {
  for (const name of JOB_NAMES) {
    await boss.work<JobPayloads[typeof name]>(
      name,
      { localConcurrency: 1, batchSize: 1, pollingIntervalSeconds: POLLING_SECONDS[name] ?? 2 },
      async (jobs) => {
        for (const job of jobs) await runJob(deps, name, job.data, attemptOf(job.retryCount, name));
      },
    );
  }
  await boss.schedule('cleanup.orphan-uploads', ORPHAN_CLEANUP_CRON, {}, { tz: 'Europe/Istanbul' });
  await boss.schedule('posts.sweep-scheduled', SCHEDULED_SWEEP_CRON, {});
  await boss.schedule('competitions.sweep-deadlines', SCHEDULED_SWEEP_CRON, {});
  await boss.schedule('cleanup.expired-sessions', EXPIRED_SESSIONS_CRON, {});
  await boss.schedule('notifications.send-push', SCHEDULED_SWEEP_CRON, {});
  await boss.schedule('live-events.sweep', SCHEDULED_SWEEP_CRON, {});
  deps.logger.info({ queues: JOB_NAMES }, 'worker started');
}
