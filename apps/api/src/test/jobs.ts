import type { JobName, JobPayloads, JobQueue } from '../lib/jobs';

export interface SentJob {
  name: JobName;
  data: JobPayloads[JobName];
}

export interface MemoryJobQueue extends JobQueue {
  sent: SentJob[];
}

/** Collects sent jobs so tests can assert what a service enqueued. */
export function createMemoryJobQueue(): MemoryJobQueue {
  const sent: SentJob[] = [];
  return {
    sent,
    send(name, data) {
      sent.push({ name, data });
      return Promise.resolve();
    },
  };
}
