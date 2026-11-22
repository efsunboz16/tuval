// The web connection the phone is uploading for (ARCHITECTURE.md §8.2), kept on the device
// so a restart neither loses it nor claims the same code twice. Closing it waits for its
// works in the upload queue; the queue runner calls `settleWebSession` as the queue moves.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { api } from '@/lib/api';

import type { QueueItem } from './queue-state';
import { completionOf, connectedSession, type WebSession } from './web-session-state';

const STORAGE_KEY = 'tuval_web_session';
const RETRY_MS = 30_000;

let current: WebSession | null = null;
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function set(next: WebSession | null) {
  current = next;
  emit();
  const write = next
    ? AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    : AsyncStorage.removeItem(STORAGE_KEY);
  void write.catch(() => undefined);
}

/** Reads the stored connection once; screens re-render when it arrives. */
export function loadWebSession(): Promise<void> {
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      // A claim made while this was being read wins over the stored one.
      if (!current && raw) current = JSON.parse(raw) as WebSession;
    })
    .catch(() => undefined)
    .finally(() => {
      loaded = true;
      emit();
    });
  return loading;
}

export function getWebSession(): WebSession | null {
  return current;
}

export function setWebSession(session: WebSession) {
  set(session);
}

/** "Bitir": the session closes once its works are through the queue. */
export function finishWebSession() {
  if (current) set({ ...current, finishing: true });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = () => (loaded ? current : null);

/** The connection new works go to, for the signed-in person; null when there is none. */
export function useWebSession(ownerId: string | null): WebSession | null {
  void loadWebSession();
  const session = useSyncExternalStore(subscribe, snapshot);
  return connectedSession(session, ownerId, new Date());
}

/** The stored connection as it is, finishing or not (for the queue runner). */
export function useStoredWebSession(): WebSession | null {
  void loadWebSession();
  return useSyncExternalStore(subscribe, snapshot);
}

let settling = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Closes a finishing session when its works are done: POST /upload-sessions/:id/complete.
 * A session the server no longer takes (expired, cancelled from the web) is forgotten;
 * a network failure tries again in half a minute.
 */
export async function settleWebSession(
  ownerId: string | null,
  items: readonly QueueItem[],
): Promise<void> {
  await loadWebSession();
  const session = current;
  const next = completionOf(session, ownerId, items, new Date());
  if (!session || next.type === 'none' || next.type === 'wait' || settling) return;
  if (next.type === 'drop') {
    set(null);
    return;
  }
  settling = true;
  try {
    const res = await api['upload-sessions'][':id'].complete.$post({
      param: { id: session.id },
      json: { artworkIds: next.artworkIds },
    });
    const status: number = res.status;
    // 5xx and rate limits are worth another try; any other answer is final.
    if (status === 429 || status >= 500) throw new Error(`complete ${status}`);
    if (current?.id === session.id) set(null);
  } catch {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void settleWebSession(ownerId, items), RETRY_MS);
  } finally {
    settling = false;
  }
}
