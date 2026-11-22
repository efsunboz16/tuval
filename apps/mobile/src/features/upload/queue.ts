// The persistent upload queue (ARCHITECTURE.md §9): each image is moved into the app's
// documents folder and the queue is a JSON file next to it, so closing the app loses
// nothing. On the next start the queue carries on from the step it had reached.
import type { ArtworkDraftTicket, ArtworkUpload } from '@tuval/shared';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { notificationAsync, NotificationFeedbackType } from 'expo-haptics';
import { useSyncExternalStore } from 'react';

import { api, errorCodeOf } from '@/lib/api';
import { queryClient } from '@/lib/query';

import {
  applyEvent,
  classifyStatus,
  isActive,
  newItem,
  nextAction,
  retryNow,
  type DraftBody,
  type QueueAction,
  type QueueEvent,
  type QueueItem,
} from './queue-state';
import type { RenderedImage } from './render';

const QUEUE_VERSION = 1;
const folder = new Directory(Paths.document, 'uploads');
const indexFile = new File(folder, 'queue.json');

export interface QueueSnapshot {
  items: readonly QueueItem[];
  /** Share of the image sent, 0–1, for items being uploaded right now (not persisted). */
  progress: ReadonlyMap<string, number>;
}

let items: QueueItem[] = [];
let loaded = false;
let owner: string | null = null;
const progress = new Map<string, number>();
let snapshot: QueueSnapshot = { items, progress: new Map() };
const listeners = new Set<() => void>();

function emit() {
  snapshot = { items, progress: new Map(progress) };
  for (const listener of listeners) listener();
}

function persist() {
  folder.create({ idempotent: true, intermediates: true });
  if (!indexFile.exists) indexFile.create();
  indexFile.writeSync(JSON.stringify({ version: QUEUE_VERSION, items }));
}

function setItems(next: QueueItem[]) {
  items = next;
  persist();
  emit();
}

function replace(updated: QueueItem) {
  setItems(items.map((item) => (item.id === updated.id ? updated : item)));
}

function deleteImage(item: QueueItem) {
  try {
    const file = new File(folder, item.fileName);
    if (file.exists) file.delete();
  } catch {
    // A file that cannot be removed now is only a few megabytes; the item is gone anyway.
  }
}

function load() {
  if (loaded) return;
  loaded = true;
  try {
    if (indexFile.exists) {
      const parsed = JSON.parse(indexFile.textSync()) as { version?: number; items?: QueueItem[] };
      if (parsed.version === QUEUE_VERSION && Array.isArray(parsed.items)) items = parsed.items;
    }
  } catch {
    items = [];
  }
  // No listeners to tell yet (and this may run during a render).
  snapshot = { items, progress: new Map(progress) };
}

/** Adds a rendered artwork with its label; it starts uploading straight away. */
export function enqueue(input: {
  ownerId: string;
  image: RenderedImage;
  draft: Omit<DraftBody, 'file'>;
}): QueueItem {
  load();
  const id = randomUUID();
  const fileName = `${id}.jpg`;
  folder.create({ idempotent: true, intermediates: true });
  new File(input.image.uri).moveSync(new File(folder, fileName));
  const { image } = input;
  const item = newItem({
    id,
    ownerId: input.ownerId,
    fileName,
    draft: {
      ...input.draft,
      file: {
        mime: image.mime,
        bytes: image.bytes,
        width: image.width,
        height: image.height,
        sha256: image.sha256,
      },
    },
    now: new Date(),
  });
  setItems([...items, item]);
  void drain();
  return item;
}

export function retryUpload(id: string) {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) return;
  replace(retryNow(item));
  void drain();
}

/** Removes a finished or failed item (the image goes with it). */
export function dismissUpload(id: string) {
  const item = items.find((candidate) => candidate.id === id);
  if (!item || isActive(item)) return;
  deleteImage(item);
  setItems(items.filter((candidate) => candidate.id !== id));
}

/** The signed-in account; only its items are sent. Null pauses the queue. */
export function setQueueOwner(userId: string | null) {
  load();
  owner = userId;
  void drain();
}

async function perform(item: QueueItem, action: QueueAction): Promise<QueueEvent> {
  try {
    switch (action) {
      case 'createDraft': {
        const res = await api.artworks.drafts.$post({ json: item.draft });
        const status: number = res.status;
        if (status !== 201) return classifyStatus(status, action, await errorCodeOf(res));
        const ticket = (await res.json()) as ArtworkDraftTicket;
        return {
          type: 'drafted',
          artworkId: ticket.artwork.id,
          slug: ticket.artwork.slug,
          upload: ticket.upload,
        };
      }
      case 'renewUrl': {
        const res = await api.artworks[':id']['upload-url'].$post({
          param: { id: item.artworkId ?? '' },
        });
        const status: number = res.status;
        if (status !== 200) return classifyStatus(status, action, await errorCodeOf(res));
        return { type: 'renewed', upload: (await res.json()) as ArtworkUpload };
      }
      case 'put': {
        const file = new File(folder, item.fileName);
        if (!file.exists || !item.upload) return { type: 'fail', error: 'file' };
        progress.set(item.id, 0);
        emit();
        const result = await file.upload(item.upload.url, {
          httpMethod: 'PUT',
          headers: item.upload.headers,
          onProgress: ({ bytesSent, totalBytes }) => {
            progress.set(item.id, totalBytes > 0 ? bytesSent / totalBytes : 0);
            emit();
          },
        });
        if (result.status >= 200 && result.status < 300) return { type: 'put' };
        return classifyStatus(result.status, action, null);
      }
      case 'complete': {
        const res = await api.artworks[':id'].complete.$post({
          param: { id: item.artworkId ?? '' },
        });
        const status: number = res.status;
        if (status !== 200) return classifyStatus(status, action, await errorCodeOf(res));
        return { type: 'completed' };
      }
    }
  } catch {
    return { type: 'retry', error: 'network' };
  } finally {
    progress.delete(item.id);
  }
}

let draining = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Wakes the queue when the earliest waiting item is due. */
function scheduleNext() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!owner) return;
  const due = items
    .filter((item) => item.ownerId === owner && isActive(item) && item.nextAttemptAt)
    .map((item) => Date.parse(item.nextAttemptAt!));
  if (due.length === 0) return;
  timer = setTimeout(() => void drain(), Math.max(0, Math.min(...due) - Date.now()) + 50);
}

/** Works through every item that is due, one request at a time. */
export async function drain(): Promise<void> {
  load();
  if (draining || !owner) return;
  draining = true;
  try {
    for (;;) {
      const now = new Date();
      const current = owner;
      const item = items.find(
        (candidate) => candidate.ownerId === current && nextAction(candidate, now),
      );
      if (!item) break;
      const event = await perform(item, nextAction(item, now)!);
      // The artist may have dismissed or retried it meanwhile; build on what is there now.
      const latest = items.find((candidate) => candidate.id === item.id);
      if (!latest) continue;
      const updated = applyEvent(latest, event, new Date());
      replace(updated);
      if (updated.step === 'done') {
        deleteImage(updated);
        void notificationAsync(NotificationFeedbackType.Success).catch(() => undefined);
        void queryClient.invalidateQueries({ queryKey: ['profile-artworks'] });
      }
    }
  } finally {
    draining = false;
    scheduleNext();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The queue as the screens show it: the signed-in account's items, oldest first. */
export function useUploadQueue(ownerId: string | null): QueueSnapshot {
  load();
  const current = useSyncExternalStore(subscribe, () => snapshot);
  return {
    items: current.items.filter((item) => item.ownerId === ownerId),
    progress: current.progress,
  };
}
