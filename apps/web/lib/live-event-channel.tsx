'use client';

import { clockOffsetMs, liveEventStateSchema, type LiveEventState } from '@tuval/shared';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import { api } from '@/lib/api';

/** How often the fallback asks when the stream is down (EVENTS.md §6). */
const POLL_MS = 2_000;
/** A closed stream (the server said no, or a proxy cut it) is tried again this often. */
const REOPEN_MS = 15_000;

/** `live`: the stream is open; `polling`: it is not, the state is asked for every 2 s. */
export type LiveChannelMode = 'connecting' | 'live' | 'polling' | 'gone';

export interface LiveChannel {
  state: LiveEventState | null;
  /** The server's clock minus this one's, in ms. */
  offsetMs: number;
  mode: LiveChannelMode;
}

const parse = (data: unknown) => {
  const parsed = liveEventStateSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
};

/**
 * A live event's channel (ROADMAP 11.2, EVENTS.md §6): the browser's `EventSource` on
 * /api/v1/live-events/:id/stream through this origin, which reconnects by itself a second
 * after a drop. While it is down the state is polled every two seconds; when the tab comes
 * back into view it is asked for at once. Every message is the whole state, so the newest
 * revision simply wins.
 */
export function useLiveEventChannel(eventId: string | null): LiveChannel {
  const [channel, setChannel] = useState<LiveChannel>({
    state: null,
    offsetMs: 0,
    mode: 'connecting',
  });

  useEffect(() => {
    if (!eventId) return;
    let stopped = false;
    let source: EventSource | null = null;
    let pollTimer: number | undefined;
    let reopenTimer: number | undefined;

    const accept = (state: LiveEventState, receivedAt: number, sentAt?: number) => {
      setChannel((current) =>
        current.state && state.revision < current.state.revision
          ? current
          : { ...current, state, offsetMs: clockOffsetMs(state.serverNow, receivedAt, sentAt) },
      );
    };
    const setMode = (mode: LiveChannelMode) =>
      setChannel((current) => (current.mode === mode ? current : { ...current, mode }));

    async function pollOnce() {
      const sentAt = Date.now();
      try {
        const res = await api['live-events'][':id'].state.$get({ param: { id: eventId ?? '' } });
        if (stopped) return;
        if (res.status === 404) {
          stopPolling();
          source?.close();
          return setMode('gone');
        }
        if (res.status !== 200) return;
        const state = parse(await res.json());
        if (state && !stopped) accept(state, Date.now(), sentAt);
      } catch {
        // Offline: the next tick tries again.
      }
    }

    function startPolling() {
      if (pollTimer !== undefined || stopped) return;
      setMode('polling');
      void pollOnce();
      pollTimer = window.setInterval(() => void pollOnce(), POLL_MS);
    }

    function stopPolling() {
      window.clearInterval(pollTimer);
      pollTimer = undefined;
    }

    function open() {
      source?.close();
      const next = new EventSource(`/api/v1/live-events/${eventId}/stream`);
      source = next;
      next.onopen = () => {
        stopPolling();
        setMode('live');
      };
      next.onmessage = (message: MessageEvent<string>) => {
        try {
          const state = parse(JSON.parse(message.data));
          if (state) accept(state, Date.now());
        } catch {
          // A broken message: the next one carries the whole state again.
        }
      };
      next.onerror = () => {
        startPolling();
        // CONNECTING: the browser retries in a second. CLOSED: it gave up; so do we, a while.
        if (next.readyState === EventSource.CLOSED) {
          window.clearTimeout(reopenTimer);
          reopenTimer = window.setTimeout(open, REOPEN_MS);
        }
      };
    }

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void pollOnce();
      if (source?.readyState === EventSource.CLOSED) open();
    };

    open();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      source?.close();
      stopPolling();
      window.clearTimeout(reopenTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [eventId]);

  return channel;
}

/** The server's time now, ticking while `active` (countdowns). */
export function useServerNow(offsetMs: number, active: boolean, everyMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [active, everyMs]);
  return now + offsetMs;
}

const LiveEventChannelContext = createContext<LiveChannel | null>(null);

/** One channel for a page's live parts (the status, the places, the countdown). */
export function LiveEventChannelProvider({
  eventId,
  children,
}: {
  eventId: string;
  children: ReactNode;
}) {
  const channel = useLiveEventChannel(eventId);
  return <LiveEventChannelContext value={channel}>{children}</LiveEventChannelContext>;
}

/** The page's channel; null on a page without one (an event that is over). */
export function useLiveEvent(): LiveChannel | null {
  return use(LiveEventChannelContext);
}
