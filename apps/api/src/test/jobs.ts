import type { JobName, JobPayloads, JobQueue, SendOptions } from '../lib/jobs';

export interface SentJob {
  name: JobName;
  data: JobPayloads[JobName];
  options?: SendOptions;
}

export interface MemoryJobQueue extends JobQueue {
  sent: SentJob[];
}

/** Collects sent jobs so tests can assert what a service enqueued. */
export function createMemoryJobQueue(): MemoryJobQueue {
  const sent: SentJob[] = [];
  return {
    sent,
    send(name, data, options) {
      sent.push({ name, data, ...(options ? { options } : {}) });
      return Promise.resolve();
    },
  };
}
