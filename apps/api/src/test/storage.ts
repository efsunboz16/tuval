import type { BucketKind, PutInput, Storage } from '../lib/storage';

interface StoredObject {
  body: Uint8Array;
  contentType: string | undefined;
  cacheControl: string | undefined;
}

export interface MemoryStorage extends Storage {
  objects: Map<string, StoredObject>;
  /** Stands in for the browser's PUT to a presigned URL. */
  upload(bucket: BucketKind, key: string, body: Uint8Array, contentType: string): void;
  keys(bucket: BucketKind): string[];
}

const id = (bucket: BucketKind, key: string) => `${bucket}/${key}`;

/** In-memory Storage for service and route tests. The S3 implementation has its own test. */
export function createMemoryStorage(): MemoryStorage {
  const objects = new Map<string, StoredObject>();

  return {
    objects,
    upload(bucket, key, body, contentType) {
      objects.set(id(bucket, key), { body, contentType, cacheControl: undefined });
    },
    keys(bucket) {
      return [...objects.keys()]
        .filter((name) => name.startsWith(`${bucket}/`))
        .map((name) => name.slice(bucket.length + 1));
    },
    presignPut: ({ bucket, key, contentType, contentLength, expiresInSeconds }) =>
      Promise.resolve(
        `https://storage.test/${bucket}/${key}?type=${encodeURIComponent(contentType)}` +
          `&length=${contentLength}&expires=${expiresInSeconds}`,
      ),
    head(bucket, key) {
      const object = objects.get(id(bucket, key));
      return Promise.resolve(
        object ? { bytes: object.body.byteLength, contentType: object.contentType } : null,
      );
    },
    get(bucket, key) {
      return Promise.resolve(objects.get(id(bucket, key))?.body ?? null);
    },
    put({ bucket, key, body, contentType, cacheControl }: PutInput) {
      objects.set(id(bucket, key), { body, contentType, cacheControl });
      return Promise.resolve();
    },
    delete(bucket, key) {
      objects.delete(id(bucket, key));
      return Promise.resolve();
    },
  };
}
