import pg from 'pg';

import type { Db } from '../../db/client';
import type { Logger } from '../../lib/logger';
import type { Storage } from '../../lib/storage';
import { LIVE_EVENT_CHANNEL, LIVE_EVENT_VOTES_SUFFIX } from './repository';
import { loadLiveState, type LoadedLiveState } from './state';

/**
 * The live channel's hub in one API process (ROADMAP 11.2, EVENTS.md §6). Changes are
 * written to the database and signalled with `pg_notify` (`signalLiveEvent`); every
 * process listens on one connection of its own, so any number of them, and a separate
 * worker, all hear every change. On a notice the hub reads the event once and hands it to
 * everyone watching it in this process: a hundred viewers cost one read, not a hundred.
 */

export interface LiveListener {
  /** The event as it is now; each connection shapes its own message from it. */
  send(state: LoadedLiveState): void;
  /** The event is gone, or the server is stopping. */
  end(): void;
}

export interface LiveChannel {
  /** Starts sending the event's state to `listener`, at once if it is known. */
  subscribe(eventId: string, listener: LiveListener): () => void;
  /** Reads the event again and sends it to those watching. */
  refresh(eventId: string): void;
  /** Connections open now. */
  size(): number;
  /** Ends every connection and stops listening. */
  close(): Promise<void>;
}

/**
 * A vote's notice (11.8) only moves the stage's count: a hundred of them in a few seconds
 * are read together, once in this long, while a change of state is read at once.
 */
export const LIVE_VOTES_READ_MS = 250;

/** Where the hub hears about changes: Postgres in the running API, nothing in tests. */
export interface ChangeSource {
  start(handlers: {
    /** `votes`: only a vote came in (no new revision). */
    changed(eventId: string, votes?: boolean): void;
    reconnected(): void;
  }): Promise<void>;
  close(): Promise<void>;
}

interface Topic {
  listeners: Set<LiveListener>;
  state: LoadedLiveState | null;
  loading: boolean;
  /** A change came in while reading: read again. */
  dirty: boolean;
  /** Votes came in: read once this runs out. */
  votesTimer: ReturnType<typeof setTimeout> | null;
}

export interface LiveChannelOptions {
  db: Db;
  /** Signs the organiser's links to the works' images. */
  storage: Storage;
  logger: Logger;
  source?: ChangeSource;
}

export function createLiveChannel({
  db,
  storage,
  logger,
  source,
}: LiveChannelOptions): LiveChannel & { start(): Promise<void> } {
  const topics = new Map<string, Topic>();
  let closed = false;

  async function load(eventId: string, topic: Topic): Promise<void> {
    topic.loading = true;
    try {
      do {
        topic.dirty = false;
        let state: LoadedLiveState | null;
        try {
          state = await loadLiveState(db, storage, eventId);
        } catch (error) {
          // The database is away; viewers keep the last state and the next notice retries.
          logger.error({ err: error, eventId }, 'live channel could not read an event');
          return;
        }
        if (topics.get(eventId) !== topic) return;
        if (!state) {
          for (const listener of topic.listeners) listener.end();
          topics.delete(eventId);
          return;
        }
        topic.state = state;
        for (const listener of topic.listeners) listener.send(state);
      } while (topic.dirty);
    } finally {
      topic.loading = false;
    }
  }

  function refresh(eventId: string): void {
    const topic = topics.get(eventId);
    if (!topic) return;
    // This read brings the votes too.
    if (topic.votesTimer) {
      clearTimeout(topic.votesTimer);
      topic.votesTimer = null;
    }
    if (topic.loading) {
      topic.dirty = true;
      return;
    }
    void load(eventId, topic);
  }

  /** Votes: one read for all of them in the next `LIVE_VOTES_READ_MS`. */
  function refreshVotes(eventId: string): void {
    const topic = topics.get(eventId);
    if (!topic || topic.votesTimer) return;
    topic.votesTimer = setTimeout(() => {
      topic.votesTimer = null;
      refresh(eventId);
    }, LIVE_VOTES_READ_MS);
  }

  return {
    async start() {
      await source?.start({
        changed: (eventId, votes) => (votes ? refreshVotes(eventId) : refresh(eventId)),
        // Notices sent while the listener was away are lost: read everything watched.
        reconnected: () => {
          for (const eventId of topics.keys()) refresh(eventId);
        },
      });
    },

    subscribe(eventId, listener) {
      if (closed) {
        listener.end();
        return () => {};
      }
      let topic = topics.get(eventId);
      if (!topic) {
        topic = {
          listeners: new Set(),
          state: null,
          loading: false,
          dirty: false,
          votesTimer: null,
        };
        topics.set(eventId, topic);
      }
      topic.listeners.add(listener);
      if (topic.state) listener.send(topic.state);
      else if (!topic.loading) void load(eventId, topic);
      const subscribed = topic;
      return () => {
        subscribed.listeners.delete(listener);
        if (subscribed.listeners.size === 0 && topics.get(eventId) === subscribed) {
          if (subscribed.votesTimer) clearTimeout(subscribed.votesTimer);
          topics.delete(eventId);
        }
      };
    },

    refresh,

    size() {
      let total = 0;
      for (const topic of topics.values()) total += topic.listeners.size;
      return total;
    },

    async close() {
      closed = true;
      for (const topic of topics.values()) {
        if (topic.votesTimer) clearTimeout(topic.votesTimer);
        for (const listener of topic.listeners) listener.end();
      }
      topics.clear();
      await source?.close();
    },
  };
}

const RETRY_FIRST_MS = 500;
const RETRY_MAX_MS = 10_000;

/**
 * `LISTEN live_event` on a connection outside the pool, so a busy pool never delays a
 * notice. A lost connection is made again (0.5 s, doubling up to 10 s) and the hub then
 * reads everything watched, since notices sent meanwhile are gone.
 */
export function createPgChangeSource({
  connectionString,
  logger,
}: {
  connectionString: string;
  logger: Logger;
}): ChangeSource {
  let client: pg.Client | null = null;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let delay = RETRY_FIRST_MS;
  let handlers: Parameters<ChangeSource['start']>[0] | undefined;

  function lost(lostClient: pg.Client, error?: unknown) {
    if (client !== lostClient) return;
    client = null;
    lostClient.end().catch(() => {});
    if (!closed) logger.warn({ err: error }, 'live channel listener lost; reconnecting');
    retry();
  }

  function retry() {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      connect(true).catch((error: unknown) => {
        logger.warn({ err: error }, 'live channel listener could not reconnect');
        delay = Math.min(delay * 2, RETRY_MAX_MS);
        retry();
      });
    }, delay);
  }

  async function connect(again: boolean) {
    const next = new pg.Client({
      connectionString,
      application_name: 'tuval-live',
      keepAlive: true,
    });
    next.on('notification', (message) => {
      if (message.channel === LIVE_EVENT_CHANNEL && message.payload) {
        const votes = message.payload.endsWith(LIVE_EVENT_VOTES_SUFFIX);
        handlers?.changed(
          votes ? message.payload.slice(0, -LIVE_EVENT_VOTES_SUFFIX.length) : message.payload,
          votes,
        );
      }
    });
    next.on('error', (error) => lost(next, error));
    next.on('end', () => lost(next));
    try {
      await next.connect();
      await next.query(`listen ${LIVE_EVENT_CHANNEL}`);
    } catch (error) {
      next.end().catch(() => {});
      throw error;
    }
    if (closed) {
      await next.end();
      return;
    }
    client = next;
    delay = RETRY_FIRST_MS;
    if (again) handlers?.reconnected();
  }

  return {
    async start(nextHandlers) {
      handlers = nextHandlers;
      try {
        await connect(false);
      } catch (error) {
        // The API still serves; the channel catches up once Postgres answers.
        logger.error({ err: error }, 'live channel listener could not connect');
        retry();
      }
    },
    async close() {
      closed = true;
      clearTimeout(timer);
      const current = client;
      client = null;
      await current?.end().catch(() => {});
    },
  };
}
