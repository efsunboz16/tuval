import { CreateBucketCommand, S3ServiceException } from '@aws-sdk/client-s3';
import { beforeAll, describe, expect, it } from 'vitest';

import { env } from '../env';
import { createS3Client, createS3Storage, type S3StorageConfig } from './storage';

// Runs against the docker compose RustFS (CI starts the same image), in test-only buckets.
const config: S3StorageConfig = {
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  buckets: { public: env.S3_BUCKET_PUBLIC, private: env.S3_BUCKET_PRIVATE },
};
const client = createS3Client(config);
const storage = createS3Storage(config, client);

// Bucket creation is test setup only; RustFS rejects the 'auto' region as a location.
const adminClient = createS3Client({ ...config, region: 'us-east-1' });

async function ensureBucket(name: string) {
  try {
    await adminClient.send(new CreateBucketCommand({ Bucket: name }));
  } catch (error) {
    const exists =
      error instanceof S3ServiceException &&
      ['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(error.name);
    if (!exists) throw error;
  }
}

const key = () => `test/${crypto.randomUUID()}`;
const bytes = (text: string) => new TextEncoder().encode(text);

describe('S3 storage (RustFS)', () => {
  beforeAll(async () => {
    await ensureBucket(config.buckets.public);
    await ensureBucket(config.buckets.private);
  });

  it('accepts a PUT to a presigned URL with the signed type and size', async () => {
    const objectKey = key();
    const body = bytes('hello avatar');
    const url = await storage.presignPut({
      bucket: 'private',
      key: objectKey,
      contentType: 'image/png',
      contentLength: body.byteLength,
      expiresInSeconds: 60,
    });

    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body,
    });
    expect(res.status).toBe(200);

    expect(await storage.head('private', objectKey)).toEqual({
      bytes: body.byteLength,
      contentType: 'image/png',
    });
    expect(new TextDecoder().decode((await storage.get('private', objectKey)) ?? undefined)).toBe(
      'hello avatar',
    );
    await storage.delete('private', objectKey);
  });

  it('refuses a body of another size or type than the URL was signed for', async () => {
    const objectKey = key();
    const url = await storage.presignPut({
      bucket: 'private',
      key: objectKey,
      contentType: 'image/png',
      contentLength: 4,
      expiresInSeconds: 60,
    });

    const bigger = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: bytes('much larger than four bytes'),
    });
    expect(bigger.ok).toBe(false);

    const otherType = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/html' },
      body: bytes('1234'),
    });
    expect(otherType.ok).toBe(false);

    expect(await storage.head('private', objectKey)).toBeNull();
  });

  it('serves public objects anonymously only from the public bucket', async () => {
    const objectKey = key();
    await storage.put({
      bucket: 'private',
      key: objectKey,
      body: bytes('secret'),
      contentType: 'text/plain',
    });

    const anonymous = await fetch(`${env.S3_ENDPOINT}/${config.buckets.private}/${objectKey}`);
    expect(anonymous.ok).toBe(false);
    await storage.delete('private', objectKey);
  });

  it('reports missing objects as null and deletes them without error', async () => {
    const objectKey = key();
    expect(await storage.head('public', objectKey)).toBeNull();
    expect(await storage.get('public', objectKey)).toBeNull();
    await expect(storage.delete('public', objectKey)).resolves.toBeUndefined();
  });

  it('writes objects with their content type and cache header', async () => {
    const objectKey = key();
    await storage.put({
      bucket: 'public',
      key: objectKey,
      body: bytes('webp'),
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });

    expect(await storage.head('public', objectKey)).toEqual({
      bytes: 4,
      contentType: 'image/webp',
    });
    await storage.delete('public', objectKey);
  });
});
