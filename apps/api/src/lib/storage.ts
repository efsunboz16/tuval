import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NotFound,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Object storage behind one small interface (ARCHITECTURE.md §8.3). Uploads go from the
 * client straight to the private bucket through presigned PUT URLs; the API only checks
 * and processes them. Originals never land in the public bucket. Keys come from
 * `storage-keys.ts`.
 */

export type BucketKind = 'public' | 'private';

export interface ObjectInfo {
  bytes: number;
  contentType: string | undefined;
  lastModified: Date | undefined;
}

export interface ListedObject {
  key: string;
  bytes: number;
  lastModified: Date | undefined;
}

export interface PresignPutInput {
  bucket: BucketKind;
  key: string;
  contentType: string;
  /**
   * Signed, so the storage rejects a body of any other size. Left out only for a trusted
   * writer whose output size is not known in advance (the digitizer, ROADMAP 9.4).
   */
  contentLength?: number;
  expiresInSeconds: number;
}

export interface PutInput {
  bucket: BucketKind;
  key: string;
  body: Uint8Array;
  contentType: string;
  cacheControl?: string;
}

export interface PresignGetInput {
  bucket: BucketKind;
  key: string;
  expiresInSeconds: number;
}

export interface CopyInput {
  from: { bucket: BucketKind; key: string };
  to: { bucket: BucketKind; key: string };
  /** Given either, the copy gets fresh metadata (type and cache header) instead of the source's. */
  contentType?: string;
  cacheControl?: string;
}

export interface Storage {
  presignPut(input: PresignPutInput): Promise<string>;
  /** A short-lived link to one object, e.g. a private artwork's variant shown to its owner. */
  presignGet(input: PresignGetInput): Promise<string>;
  /** Size and type of an object, or null when there is none. */
  head(bucket: BucketKind, key: string): Promise<ObjectInfo | null>;
  /** The whole object, or null when there is none. Up to upload size (25 MB), not for streaming. */
  get(bucket: BucketKind, key: string): Promise<Uint8Array | null>;
  put(input: PutInput): Promise<void>;
  /** Copies within or across buckets on the storage side; the bytes do not pass through the API. */
  copy(input: CopyInput): Promise<void>;
  /** Every object whose key starts with `prefix`, across all pages. */
  list(bucket: BucketKind, prefix: string): Promise<ListedObject[]>;
  /** Deleting a missing object is not an error. */
  delete(bucket: BucketKind, key: string): Promise<void>;
  deleteMany(bucket: BucketKind, keys: readonly string[]): Promise<void>;
  /** Deletes everything under `prefix`; returns how many objects there were. */
  deletePrefix(bucket: BucketKind, prefix: string): Promise<number>;
}

/** Parallel single deletes: R2 and RustFS agree on DeleteObject, less so on batch deletes' checksums. */
const DELETE_CONCURRENCY = 8;

/** Runs `task` over `items`, at most `limit` at a time. */
export async function eachLimited<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      await task(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** A prefix must name a folder (`uploads/`, `art/{id}/`): an empty one would reach the whole bucket. */
export function assertFolderPrefix(prefix: string): void {
  if (!/^[a-z]+\/([^/]+\/)*$/.test(prefix) || prefix.includes('..')) {
    throw new Error(`not a folder prefix: ${prefix}`);
  }
}

/**
 * How long a presigned GET for a private object lasts. Pages ask for a fresh one on
 * every render, so this only has to outlive one viewing.
 */
export const PRIVATE_VIEW_URL_TTL_SECONDS = 15 * 60;

/** Cache header for content-addressed public objects: the key changes whenever the bytes do. */
export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  buckets: Record<BucketKind, string>;
}

function isMissing(error: unknown): boolean {
  return error instanceof NotFound || error instanceof NoSuchKey;
}

export function createS3Client(config: S3StorageConfig): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // RustFS serves buckets by path; R2 accepts both forms.
    forcePathStyle: true,
    // Default checksums would be signed into presigned URLs, which browsers cannot satisfy
    // and R2 does not support.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export function createS3Storage(config: S3StorageConfig, client = createS3Client(config)): Storage {
  const bucketName = (bucket: BucketKind) => config.buckets[bucket];

  const storage: Storage = {
    presignPut: ({ bucket, key, contentType, contentLength, expiresInSeconds }) =>
      getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucketName(bucket),
          Key: key,
          ContentType: contentType,
          ...(contentLength === undefined ? {} : { ContentLength: contentLength }),
        }),
        {
          expiresIn: expiresInSeconds,
          signableHeaders: new Set(
            contentLength === undefined ? ['content-type'] : ['content-type', 'content-length'],
          ),
        },
      ),

    presignGet: ({ bucket, key, expiresInSeconds }) =>
      getSignedUrl(client, new GetObjectCommand({ Bucket: bucketName(bucket), Key: key }), {
        expiresIn: expiresInSeconds,
      }),

    async head(bucket, key) {
      try {
        const result = await client.send(
          new HeadObjectCommand({ Bucket: bucketName(bucket), Key: key }),
        );
        return {
          bytes: result.ContentLength ?? 0,
          contentType: result.ContentType,
          lastModified: result.LastModified,
        };
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    async get(bucket, key) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: bucketName(bucket), Key: key }),
        );
        return result.Body ? await result.Body.transformToByteArray() : new Uint8Array();
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    async put({ bucket, key, body, contentType, cacheControl }) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucketName(bucket),
          Key: key,
          Body: body,
          ContentType: contentType,
          ...(cacheControl ? { CacheControl: cacheControl } : {}),
        }),
      );
    },

    async copy({ from, to, contentType, cacheControl }) {
      const replace = contentType !== undefined || cacheControl !== undefined;
      await client.send(
        new CopyObjectCommand({
          Bucket: bucketName(to.bucket),
          Key: to.key,
          // Bucket and key, URL-encoded per segment as S3 expects.
          CopySource: `${bucketName(from.bucket)}/${from.key.split('/').map(encodeURIComponent).join('/')}`,
          ...(replace
            ? {
                MetadataDirective: 'REPLACE',
                ...(contentType ? { ContentType: contentType } : {}),
                ...(cacheControl ? { CacheControl: cacheControl } : {}),
              }
            : {}),
        }),
      );
    },

    async list(bucket, prefix) {
      assertFolderPrefix(prefix);
      const objects: ListedObject[] = [];
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: bucketName(bucket),
            Prefix: prefix,
            ContinuationToken: token,
          }),
        );
        for (const item of page.Contents ?? []) {
          if (item.Key === undefined) continue;
          objects.push({ key: item.Key, bytes: item.Size ?? 0, lastModified: item.LastModified });
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
      return objects;
    },

    async delete(bucket, key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucketName(bucket), Key: key }));
    },

    async deleteMany(bucket, keys) {
      await eachLimited(keys, DELETE_CONCURRENCY, (key) => storage.delete(bucket, key));
    },

    async deletePrefix(bucket, prefix) {
      const objects = await storage.list(bucket, prefix);
      await storage.deleteMany(
        bucket,
        objects.map((object) => object.key),
      );
      return objects.length;
    },
  };
  return storage;
}
