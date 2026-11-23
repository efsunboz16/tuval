import { readFileSync } from 'node:fs';

import {
  CreateBucketCommand,
  PutBucketPolicyCommand,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { beforeAll, describe, expect, it } from 'vitest';

import { env } from '../env';
import {
  assertFolderPrefix,
  createS3Client,
  createS3Storage,
  IMMUTABLE_CACHE,
  type S3StorageConfig,
} from './storage';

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
    // The same anonymous-read policy docker/storage/init.sh gives the real public bucket.
    const policy = readFileSync(
      new URL('../../../../docker/storage/public-read-policy.json', import.meta.url),
      'utf8',
    ).replaceAll('arn:aws:s3:::tuval-public/', `arn:aws:s3:::${config.buckets.public}/`);
    await adminClient.send(
      new PutBucketPolicyCommand({ Bucket: config.buckets.public, Policy: policy }),
    );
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

    expect(await storage.head('private', objectKey)).toMatchObject({
      bytes: body.byteLength,
      contentType: 'image/png',
      lastModified: expect.any(Date) as Date,
    });
    expect(new TextDecoder().decode((await storage.get('private', objectKey)) ?? undefined)).toBe(
      'hello avatar',
    );
    await storage.delete('private', objectKey);
  });

  it('signs a PUT without a size for the digitizer, still bound to its type', async () => {
    const objectKey = key();
    const url = await storage.presignPut({
      bucket: 'private',
      key: objectKey,
      contentType: 'image/jpeg',
      expiresInSeconds: 60,
    });
    const wrongType = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/html' },
      body: bytes('<p>'),
    });
    expect(wrongType.ok).toBe(false);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: bytes('any size at all'),
    });
    expect(res.status).toBe(200);
    expect((await storage.head('private', objectKey))?.bytes).toBe(15);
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

    expect(await storage.head('public', objectKey)).toMatchObject({
      bytes: 4,
      contentType: 'image/webp',
    });
    await storage.delete('public', objectKey);
  });

  it('opens a private object only through a presigned GET', async () => {
    const objectKey = key();
    await storage.put({
      bucket: 'private',
      key: objectKey,
      body: bytes('private variant'),
      contentType: 'image/webp',
    });

    const url = await storage.presignGet({
      bucket: 'private',
      key: objectKey,
      expiresInSeconds: 60,
    });
    const signed = await fetch(url);
    expect(signed.status).toBe(200);
    expect(signed.headers.get('content-type')).toBe('image/webp');
    expect(await signed.text()).toBe('private variant');

    // The same object without the signature, and a signature reused for another key.
    expect((await fetch(url.split('?')[0] ?? '')).ok).toBe(false);
    const tampered = url.replace(objectKey, key());
    expect((await fetch(tampered)).ok).toBe(false);
    await storage.delete('private', objectKey);
  });

  it('copies across buckets, keeping or replacing the metadata', async () => {
    const source = key();
    await storage.put({
      bucket: 'private',
      key: source,
      body: bytes('variant bytes'),
      contentType: 'image/avif',
    });

    const kept = key();
    await storage.copy({
      from: { bucket: 'private', key: source },
      to: { bucket: 'public', key: kept },
    });
    expect(await storage.head('public', kept)).toMatchObject({
      bytes: 13,
      contentType: 'image/avif',
    });

    // Moving to the public bucket is when a variant gets its long cache header.
    const published = key();
    await storage.copy({
      from: { bucket: 'private', key: source },
      to: { bucket: 'public', key: published },
      contentType: 'image/avif',
      cacheControl: IMMUTABLE_CACHE,
    });
    const anonymous = await fetch(`${env.S3_ENDPOINT}/${config.buckets.public}/${published}`);
    expect(anonymous.status).toBe(200);
    expect(anonymous.headers.get('cache-control')).toBe(IMMUTABLE_CACHE);
    expect(await anonymous.text()).toBe('variant bytes');

    await storage.deleteMany('public', [kept, published]);
    await storage.delete('private', source);
    expect(await storage.head('public', kept)).toBeNull();
    expect(await storage.head('public', published)).toBeNull();
  });

  it('lists a folder across pages and deletes it, leaving its neighbours', async () => {
    const folder = `test/${crypto.randomUUID()}/`;
    const neighbour = `test/${crypto.randomUUID()}/kept`;
    const keys = Array.from({ length: 3 }, (_, n) => `${folder}object-${n}`);
    for (const objectKey of [...keys, neighbour]) {
      await storage.put({
        bucket: 'private',
        key: objectKey,
        body: bytes('x'),
        contentType: 'text/plain',
      });
    }

    const listed = await storage.list('private', folder);
    expect(listed.map((object) => object.key).sort()).toEqual(keys);
    expect(
      listed.every((object) => object.bytes === 1 && object.lastModified instanceof Date),
    ).toBe(true);

    expect(await storage.deletePrefix('private', folder)).toBe(3);
    expect(await storage.list('private', folder)).toEqual([]);
    expect(await storage.head('private', neighbour)).not.toBeNull();
    await storage.delete('private', neighbour);
  });

  it('refuses prefixes that are not a folder', async () => {
    for (const prefix of ['', 'uploads', '/uploads/', 'uploads/../', 'uploads//']) {
      expect(() => assertFolderPrefix(prefix), prefix).toThrow();
      await expect(storage.deletePrefix('private', prefix)).rejects.toThrow();
    }
    expect(() => assertFolderPrefix('uploads/')).not.toThrow();
    expect(() => assertFolderPrefix('art/0190f5a2-7c1e-7b3a-9d4e-aaaaaaaaaaaa/')).not.toThrow();
  });
});
