import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NotFound,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Object storage behind one small interface (ARCHITECTURE.md §8.3). Uploads go from the
 * client straight to the private bucket through presigned PUT URLs; the API only checks
 * and processes them. Originals never land in the public bucket.
 * ROADMAP 4.1 extends this (presigned GET, copy) for the artwork pipeline.
 */

export type BucketKind = 'public' | 'private';

export interface ObjectInfo {
  bytes: number;
  contentType: string | undefined;
}

export interface PresignPutInput {
  bucket: BucketKind;
  key: string;
  contentType: string;
  /** Signed, so the storage rejects a body of any other size. */
  contentLength: number;
  expiresInSeconds: number;
}

export interface PutInput {
  bucket: BucketKind;
  key: string;
  body: Uint8Array;
  contentType: string;
  cacheControl?: string;
}

export interface Storage {
  presignPut(input: PresignPutInput): Promise<string>;
  /** Size and type of an object, or null when there is none. */
  head(bucket: BucketKind, key: string): Promise<ObjectInfo | null>;
  /** The whole object, or null when there is none. Only for small objects such as avatars. */
  get(bucket: BucketKind, key: string): Promise<Uint8Array | null>;
  put(input: PutInput): Promise<void>;
  /** Deleting a missing object is not an error. */
  delete(bucket: BucketKind, key: string): Promise<void>;
}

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

  return {
    presignPut: ({ bucket, key, contentType, contentLength, expiresInSeconds }) =>
      getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucketName(bucket),
          Key: key,
          ContentType: contentType,
          ContentLength: contentLength,
        }),
        {
          expiresIn: expiresInSeconds,
          signableHeaders: new Set(['content-type', 'content-length']),
        },
      ),

    async head(bucket, key) {
      try {
        const result = await client.send(
          new HeadObjectCommand({ Bucket: bucketName(bucket), Key: key }),
        );
        return { bytes: result.ContentLength ?? 0, contentType: result.ContentType };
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

    async delete(bucket, key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucketName(bucket), Key: key }));
    },
  };
}
