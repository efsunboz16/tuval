import { artworkCacheTag, CACHE_TAG, clubCacheTag, profileCacheTag } from '@tuval/shared';

import type { Logger } from './logger';

/**
 * Telling the web app what changed (ROADMAP 5.7, ARCHITECTURE.md §8.8). Services report a
 * content event; this maps it to cache tags and posts them to the web's
 * `/internal/revalidate` with the shared secret. The web caches pages' API data under
 * these tags (`home`, `gallery`, `posts`, `search`; `artwork:{id}` and
 * `profile:{username}` for pages that will be cached later). A failed delivery is
 * logged, never thrown: the change itself is done, and every cached entry still
 * expires on its own within a minute.
 */

export type ContentEvent =
  /**
   * A work appeared, changed or went away. `inGallery`: it is in the public gallery
   * before or after the change, so lists showing public works change too (and posts,
   * which embed public works).
   */
  | { type: 'artwork'; artworkId: string; username: string; inGallery: boolean }
  /** Only the portfolio page changed: order of works, blocks, page settings. */
  | { type: 'portfolio'; username: string }
  /**
   * The artist changed where they appear everywhere: name, title, avatar, username (both
   * the old and new one), or whether they are shown at all (publish, deletion).
   */
  | { type: 'artist'; usernames: string[] }
  /**
   * A club changed: its settings, members, or whether it is shown. `listed`: it is in the
   * directory (active and public) before or after the change, so the directory, search
   * and the posts that carry its name change too.
   */
  | { type: 'club'; slug: string; listed: boolean }
  /**
   * A post went out, changed while out, or was taken back (ROADMAP 6.5). `inMagazine`: it
   * is in the magazine before or after the change (public, from a listed club or the
   * platform), so the magazine and the home page change too. Drafts make no event.
   */
  | { type: 'post'; clubSlug: string | null; inMagazine: boolean }
  /**
   * A competition went out, changed, closed, was cancelled or got its results (ROADMAP
   * 6.7). `listed`: its club is in the directory, so /yarismalar and the home page's open
   * competitions change too.
   */
  | { type: 'competition'; clubSlug: string; listed: boolean }
  /**
   * A live event went out, changed, opened its lobby or was cancelled (ROADMAP 11.1).
   * `listed`: its club is in the directory, so the events under /yarismalar change too.
   */
  | { type: 'live_event'; clubSlug: string; listed: boolean };

/** Where public works and artists' names appear. */
const PUBLIC_LISTS = [CACHE_TAG.home, CACHE_TAG.gallery, CACHE_TAG.search, CACHE_TAG.posts];

/** The cache tags an event makes stale. */
export function tagsFor(event: ContentEvent): string[] {
  switch (event.type) {
    case 'artwork':
      return [
        artworkCacheTag(event.artworkId),
        profileCacheTag(event.username),
        ...(event.inGallery ? PUBLIC_LISTS : []),
      ];
    case 'portfolio':
      return [profileCacheTag(event.username)];
    case 'artist':
      return [...event.usernames.map(profileCacheTag), ...PUBLIC_LISTS];
    case 'club':
      return [
        clubCacheTag(event.slug),
        ...(event.listed
          ? [CACHE_TAG.clubs, CACHE_TAG.search, CACHE_TAG.posts, CACHE_TAG.home]
          : []),
      ];
    case 'post':
      return [
        ...(event.clubSlug ? [clubCacheTag(event.clubSlug)] : []),
        ...(event.inMagazine ? [CACHE_TAG.posts, CACHE_TAG.home] : []),
      ];
    case 'competition':
      return [
        clubCacheTag(event.clubSlug),
        ...(event.listed ? [CACHE_TAG.competitions, CACHE_TAG.home] : []),
      ];
    case 'live_event':
      return [clubCacheTag(event.clubSlug), ...(event.listed ? [CACHE_TAG.liveEvents] : [])];
  }
}

export interface Revalidator {
  /** Reports a change. Returns at once; the tags go out with the others of this tick. */
  notify(event: ContentEvent): void;
  /** Runs `listener` with each batch of tags in this process (e.g. the API's home cache). */
  onTags(listener: (tags: string[]) => void): void;
}

export interface RevalidatorOptions {
  /** The web's `/internal/revalidate`. Without it (or the secret) nothing is sent. */
  url: string | undefined;
  secret: string | undefined;
  logger: Logger;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const TIMEOUT_MS = 3000;

/** Collects tags reported in the same tick and runs `send` once with them. */
function batching(send: (tags: string[]) => void): Revalidator {
  const listeners: ((tags: string[]) => void)[] = [];
  let pending: Set<string> | null = null;
  return {
    notify(event) {
      if (!pending) {
        const batch = new Set<string>();
        pending = batch;
        queueMicrotask(() => {
          pending = null;
          const tags = [...batch];
          for (const listener of listeners) listener(tags);
          send(tags);
        });
      }
      for (const tag of tagsFor(event)) pending.add(tag);
    },
    onTags(listener) {
      listeners.push(listener);
    },
  };
}

export function createRevalidator(options: RevalidatorOptions): Revalidator {
  const { url, secret, logger } = options;
  const post = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  if (!url || !secret) {
    logger.info('WEB_REVALIDATE_URL or REVALIDATE_SECRET unset: the web is not told of changes');
  }

  return batching((tags) => {
    if (!url || !secret) return;
    post(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ tags }),
      signal: AbortSignal.timeout(timeoutMs),
    })
      .then((res) => {
        if (!res.ok) logger.warn({ status: res.status, tags }, 'revalidate: web refused');
      })
      .catch((error: unknown) => {
        logger.warn({ err: error, tags }, 'revalidate: web unreachable');
      });
  });
}

/** For tests: keeps what was reported, sends nothing. */
export function createMemoryRevalidator(): Revalidator & {
  events: ContentEvent[];
  tags: () => string[];
} {
  const events: ContentEvent[] = [];
  const inner = batching(() => undefined);
  return {
    events,
    tags: () => [...new Set(events.flatMap(tagsFor))],
    notify(event) {
      events.push(event);
      inner.notify(event);
    },
    onTags: (listener) => inner.onTags(listener),
  };
}
