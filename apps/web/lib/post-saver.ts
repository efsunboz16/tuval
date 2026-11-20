import { POST_AUTOSAVE_MS, type ManagedPost, type UpdatePostInput } from '@tuval/shared';

import { api } from '@/lib/api';

/**
 * The post editor's saving (ROADMAP 6.5, ARCHITECTURE.md §8.5), apart from React: a change
 * is saved five seconds after the last one; every save carries the version it edits, so
 * a save over someone else's is refused (CONFLICT) and saving stops instead of
 * overwriting. All of the editor's writes run one after another through `exclusive`, so
 * each starts from the latest version.
 */

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'invalid' | 'conflict';

/** What to send, read when the save runs; null while the fields cannot be saved. */
export type SaveBody = () => Omit<UpdatePostInput, 'expectedUpdatedAt'> | null;

export interface PostSaver {
  /** Something changed: save soon. */
  markDirty(): void;
  /** Saves now if anything is due. True when the server has everything. */
  flush(): Promise<boolean>;
  /** Runs a write after the ones before it. */
  exclusive<T>(write: () => Promise<T>): Promise<T>;
  /** The version the next write starts from. */
  version(): string;
  /** Takes in what the API says the post is now. */
  adopt(post: ManagedPost): void;
  /** A write that changed the post without returning all of it (the cover upload). */
  adoptVersion(updatedAt: string): void;
  /** Where the body comes from; set once the editor is ready. */
  setBody(body: SaveBody): void;
  /** On leaving the page: sends what is due with `keepalive`. */
  sendBeacon(): void;
  /** Whether leaving now would lose something. */
  hasUnsaved(): boolean;
  dispose(): void;
}

export function createPostSaver(options: {
  postId: string;
  version: string;
  onState: (state: SaveState) => void;
  onPost: (post: ManagedPost) => void;
}): PostSaver {
  const { postId, onState, onPost } = options;
  let version = options.version;
  let dirty = false;
  let conflicted = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let body: SaveBody = () => null;

  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const later = (ms: number) => {
    clear();
    timer = setTimeout(() => void saver.flush(), ms);
  };

  const saver: PostSaver = {
    markDirty() {
      if (conflicted) return;
      dirty = true;
      onState('pending');
      later(POST_AUTOSAVE_MS);
    },

    exclusive<T>(write: () => Promise<T>): Promise<T> {
      const next = queue.then(write, write);
      queue = next.catch(() => undefined);
      return next;
    },

    flush() {
      clear();
      return saver.exclusive(async () => {
        if (conflicted) return false;
        if (!dirty) return true;
        const fields = body();
        if (!fields) {
          onState('invalid');
          return false;
        }
        dirty = false;
        onState('saving');
        try {
          const res = await api.posts[':id'].$patch({
            param: { id: postId },
            json: { ...fields, expectedUpdatedAt: version },
          });
          const status: number = res.status;
          if (res.status === 200) {
            saver.adopt(await res.json());
            onState(dirty ? 'pending' : 'saved');
            return !dirty;
          }
          if (status === 409) {
            conflicted = true;
            onState('conflict');
            return false;
          }
          dirty = true;
          onState(status === 400 ? 'invalid' : 'error');
        } catch {
          dirty = true;
          onState('error');
        }
        // Try again a little later; the writer may keep typing meanwhile.
        later(POST_AUTOSAVE_MS * 2);
        return false;
      });
    },

    version: () => version,

    adopt(post) {
      version = post.updatedAt;
      onPost(post);
    },

    adoptVersion(updatedAt) {
      version = updatedAt;
    },

    setBody(next) {
      body = next;
    },

    sendBeacon() {
      if (!dirty || conflicted) return;
      const fields = body();
      if (!fields) return;
      dirty = false;
      void fetch(`/api/v1/posts/${postId}`, {
        method: 'PATCH',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...fields, expectedUpdatedAt: version }),
      });
    },

    hasUnsaved: () => dirty && !conflicted,

    dispose() {
      clear();
      if (dirty) void saver.flush();
    },
  };
  return saver;
}
