import { clockOffsetMs, liveEventStateSchema, type LiveEventState } from '@tuval/shared';
import { fetch as streamingFetch } from 'expo/fetch';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { api, apiBaseUrl } from './api';
import { authClient } from './auth';
import { createSseParser } from './sse';

/** How often the fallback asks while the stream is down (EVENTS.md §6). */
const POLL_MS = 2_000;
/** The server asks for 1 s; a stream that keeps failing waits up to this. */
const RETRY_MAX_MS = 10_000;

export type LiveChannelMode = 'connecting' | 'live' | 'polling' | 'gone';

export interface LiveChannel {
  state: LiveEventState | null;
  /** The server's clock minus the phone's, in ms: countdowns hold with a wrong phone clock. */
  offsetMs: number;
  mode: LiveChannelMode;
}

const parse = (data: unknown) => {
  const parsed = liveEventStateSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
};

/**
 * A live event's channel on the phone (ROADMAP 11.2, EVENTS.md §6): the stream read with
 * Expo's streaming `fetch`, the session cookie from the secure store. A drop is retried
 * after the server's one second (longer if it keeps failing) and polled every two seconds
 * meanwhile. In the background the stream is closed; coming back, the state is asked for
 * at once and the stream opens again.
 */
export function useLiveEventChannel(eventId: string | null): LiveChannel {
  const [channel, setChannel] = useState<LiveChannel>({
    state: null,
    offsetMs: 0,
    mode: 'connecting',
  });

  useEffect(() => {
    if (!eventId) return;
    const id = eventId;
    let stopped = false;
    let active = AppState.currentState === 'active';
    let controller: AbortController | null = null;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryMs = 1_000;
    let failures = 0;

    const accept = (state: LiveEventState, receivedAt: number, sentAt?: number) =>
      setChannel((current) =>
        current.state && state.revision < current.state.revision
          ? current
          : { ...current, state, offsetMs: clockOffsetMs(state.serverNow, receivedAt, sentAt) },
      );
    const setMode = (mode: LiveChannelMode) =>
      setChannel((current) => (current.mode === mode ? current : { ...current, mode }));

    async function pollOnce() {
      const sentAt = Date.now();
      try {
        const res = await api['live-events'][':id'].state.$get({ param: { id } });
        if (stopped) return;
        const status: number = res.status;
        if (status === 404) {
          stop();
          return setMode('gone');
        }
        if (status !== 200) return;
        const state = parse(await res.json());
        if (state) accept(state, Date.now(), sentAt);
      } catch {
        // Offline: the next tick tries again.
      }
    }

    function startPolling() {
      if (pollTimer !== undefined || stopped || !active) return;
      setMode('polling');
      void pollOnce();
      pollTimer = setInterval(() => void pollOnce(), POLL_MS);
    }

    function stopPolling() {
      clearInterval(pollTimer);
      pollTimer = undefined;
    }

    function scheduleRetry() {
      clearTimeout(retryTimer);
      if (stopped || !active) return;
      const wait = Math.min(retryMs * 2 ** Math.min(failures, 4), RETRY_MAX_MS);
      retryTimer = setTimeout(() => void connect(), wait);
    }

    async function connect() {
      controller?.abort();
      const own = new AbortController();
      controller = own;
      try {
        const cookie = await authClient.getCookie();
        const res = await streamingFetch(`${apiBaseUrl()}/api/v1/live-events/${id}/stream`, {
          headers: { accept: 'text/event-stream', ...(cookie ? { cookie } : {}) },
          credentials: 'omit',
          signal: own.signal,
        });
        if (res.status === 404) {
          stop();
          return setMode('gone');
        }
        if (res.status !== 200 || !res.body) throw new Error(`stream answered ${res.status}`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const parser = createSseParser({
          onRetry: (ms) => {
            retryMs = ms;
          },
          onMessage: (data) => {
            try {
              const state = parse(JSON.parse(data));
              if (state) accept(state, Date.now());
            } catch {
              // A broken message: the next one carries the whole state again.
            }
          },
        });
        stopPolling();
        failures = 0;
        setMode('live');
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parser.push(decoder.decode(value, { stream: true }));
        }
      } catch {
        // Dropped, refused or aborted: handled below.
      }
      if (own !== controller || stopped) return;
      failures += 1;
      startPolling();
      scheduleRetry();
    }

    function stop() {
      stopped = true;
      controller?.abort();
      stopPolling();
      clearTimeout(retryTimer);
    }

    const subscription = AppState.addEventListener('change', (next) => {
      if (stopped) return;
      const nowActive = next === 'active';
      if (nowActive === active) return;
      active = nowActive;
      if (active) {
        void pollOnce();
        failures = 0;
        void connect();
      } else {
        controller?.abort();
        controller = null;
        stopPolling();
        clearTimeout(retryTimer);
      }
    });

    if (active) void connect();
    return () => {
      stop();
      subscription.remove();
    };
  }, [eventId]);

  return channel;
}

/** The server's time now, ticking while `active` (countdowns). */
export function useServerNow(offsetMs: number, active: boolean, everyMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now + offsetMs;
}
