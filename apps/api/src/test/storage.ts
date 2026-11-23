import {
  assertFolderPrefix,
  type BucketKind,
  type CopyInput,
  type ListedObject,
  type PutInput,
  type Storage,
} from '../lib/storage';

interface StoredObject {
  body: Uint8Array;
  contentType: string | undefined;
  cacheControl: string | undefined;
  lastModified: Date;
}

export interface MemoryStorage extends Storage {
  objects: Map<string, StoredObject>;
  /** Stands in for the browser's PUT to a presigned URL; `lastModified` lets tests age it. */
  upload(
    bucket: BucketKind,
    key: string,
    body: Uint8Array,
    contentType: string,
    lastModified?: Date,
  ): void;
  keys(bucket: BucketKind): string[];
}

const id = (bucket: BucketKind, key: string) => `${bucket}/${key}`;

/** In-memory Storage for service and route tests. The S3 implementation has its own test. */
export function createMemoryStorage(): MemoryStorage {
  const objects = new Map<string, StoredObject>();

  const storage: MemoryStorage = {
    objects,
    upload(bucket, key, body, contentType, lastModified = new Date()) {
      objects.set(id(bucket, key), { body, contentType, cacheControl: undefined, lastModified });
    },
    keys(bucket) {
      return [...objects.keys()]
        .filter((name) => name.startsWith(`${bucket}/`))
        .map((name) => name.slice(bucket.length + 1));
    },
    presignPut: ({ bucket, key, contentType, contentLength, expiresInSeconds }) =>
      Promise.resolve(
        `https://storage.test/${bucket}/${key}?type=${encodeURIComponent(contentType)}` +
          `&length=${contentLength ?? 'any'}&expires=${expiresInSeconds}`,
      ),
    presignGet: ({ bucket, key, expiresInSeconds }) =>
      Promise.resolve(`https://storage.test/${bucket}/${key}?expires=${expiresInSeconds}`),
    head(bucket, key) {
      const object = objects.get(id(bucket, key));
      return Promise.resolve(
        object
          ? {
              bytes: object.body.byteLength,
              contentType: object.contentType,
              lastModified: object.lastModified,
            }
          : null,
      );
    },
    get(bucket, key) {
      return Promise.resolve(objects.get(id(bucket, key))?.body ?? null);
    },
    put({ bucket, key, body, contentType, cacheControl }: PutInput) {
      objects.set(id(bucket, key), { body, contentType, cacheControl, lastModified: new Date() });
      return Promise.resolve();
    },
    copy({ from, to, contentType, cacheControl }: CopyInput) {
      const source = objects.get(id(from.bucket, from.key));
      if (!source) return Promise.reject(new Error(`NoSuchKey: ${from.bucket}/${from.key}`));
      const replace = contentType !== undefined || cacheControl !== undefined;
      objects.set(id(to.bucket, to.key), {
        body: source.body,
        contentType: replace ? contentType : source.contentType,
        cacheControl: replace ? cacheControl : source.cacheControl,
        lastModified: new Date(),
      });
      return Promise.resolve();
    },
    list(bucket, prefix) {
      assertFolderPrefix(prefix);
      const listed: ListedObject[] = [];
      for (const key of storage.keys(bucket)) {
        if (!key.startsWith(prefix)) continue;
        const object = objects.get(id(bucket, key));
        if (object) {
          listed.push({ key, bytes: object.body.byteLength, lastModified: object.lastModified });
        }
      }
      return Promise.resolve(listed.sort((a, b) => a.key.localeCompare(b.key)));
    },
    delete(bucket, key) {
      objects.delete(id(bucket, key));
      return Promise.resolve();
    },
    deleteMany(bucket, keys) {
      for (const key of keys) objects.delete(id(bucket, key));
      return Promise.resolve();
    },
    async deletePrefix(bucket, prefix) {
      const listed = await storage.list(bucket, prefix);
      await storage.deleteMany(
        bucket,
        listed.map((object) => object.key),
      );
      return listed.length;
    },
  };
  return storage;
}
