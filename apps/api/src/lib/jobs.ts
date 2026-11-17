import type { Logger } from './logger';

/**
 * Background jobs (ARCHITECTURE.md §8.3). Services only enqueue; pg-boss runs them
 * (ROADMAP 4.3). Payloads carry ids, never file bytes or personal data.
 */
export interface JobPayloads {
  /** Turn an uploaded original into variants, thumbhash and palette. */
  'artwork.process': { artworkId: string };
  /** Visibility crossed private ↔ shown: move the variants to the matching bucket. */
  'artwork.move-assets': { artworkId: string };
  /** A soft-deleted artwork: remove its files from both buckets. */
  'artwork.delete-assets': { artworkId: string };
}

export type JobName = keyof JobPayloads;

export interface JobQueue {
  send<Name extends JobName>(name: Name, data: JobPayloads[Name]): Promise<void>;
}

/** Until the worker exists (ROADMAP 4.3): records what would have run. */
export function createLoggingJobQueue(logger: Logger): JobQueue {
  return {
    send(name, data) {
      logger.info({ job: name, data }, 'job queued (no worker yet)');
      return Promise.resolve();
    },
  };
}
