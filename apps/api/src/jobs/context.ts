import type { Db } from '../db/client';
import type { DigitizerClient } from '../lib/digitizer';
import type { JobName, JobPayloads, JobQueue } from '../lib/jobs';
import type { Logger } from '../lib/logger';
import type { PushSender } from '../modules/push/expo';
import type { Revalidator } from '../lib/revalidate';
import type { Storage } from '../lib/storage';

/** What every job may use. Tests pass the test database and the memory storage. */
export interface JobDeps {
  db: Db;
  storage: Storage;
  jobs: JobQueue;
  logger: Logger;
  /** Tells the web which cached pages a finished job made stale. */
  revalidator: Revalidator;
  /** Expo's push service; without it no pushes are sent and none are marked sent. */
  push?: PushSender;
  /** The digitizer service; without it a server digitization run fails at once. */
  digitizer?: DigitizerClient;
  now?: () => Date;
}

export interface Attempt {
  /** 1 for the first run. */
  number: number;
  /** No retry follows if this one throws. */
  last: boolean;
}

export type JobHandler<Name extends JobName> = (
  deps: JobDeps,
  data: JobPayloads[Name],
  attempt: Attempt,
) => Promise<void>;

export type JobHandlers = { [Name in JobName]: JobHandler<Name> };

/** For calling a handler directly, as tests and one-off scripts do. */
export const ONLY_ATTEMPT: Attempt = { number: 1, last: true };
