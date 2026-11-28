import {
  PROFILE_MEDIA_MAX_BYTES,
  PROFILE_MEDIA_TYPES,
  type MediaUploadTicket,
  type PostMediaCompleteInput,
  type PostMediaPurpose,
  type PostMediaResult,
  type PostMediaUploadRequest,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { IMMUTABLE_CACHE, type Storage } from '../../lib/storage';
import {
  parseUploadKey,
  postImageKey,
  sha8,
  uploadKey,
  type UploadPurpose,
} from '../../lib/storage-keys';
import { processPostCover, processPostImage } from '../media/image';
import { UPLOAD_URL_TTL_SECONDS } from '../media/service';
import { updatePostById } from './repository';
import { inMagazine, postForWriting, removeImageIfUnused } from './write';

/**
 * A post's cover and the images in its text (ROADMAP 6.5): the profile image flow, for the
 * club's writers. Only the re-encoded WebP, metadata stripped, reaches the public bucket,
 * in the post's own folder; the renderer shows no image from anywhere else.
 */

const UPLOAD_PURPOSE = { cover: 'post-cover', image: 'post-image' } as const satisfies Record<
  PostMediaPurpose,
  UploadPurpose
>;

const isAcceptedType = (value: string | undefined) =>
  PROFILE_MEDIA_TYPES.some((type) => type === value);

/** POST /posts/:id/media/upload-url */
export async function createPostUploadUrl(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  postId: string,
  input: PostMediaUploadRequest,
  now = new Date(),
): Promise<MediaUploadTicket> {
  const { actor: uploader } = await postForWriting(db, actor, postId);
  const key = uploadKey(uploader.userId, UPLOAD_PURPOSE[input.purpose]);
  const url = await storage.presignPut({
    bucket: 'private',
    key,
    contentType: input.mime,
    contentLength: input.bytes,
    expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
  });
  return {
    key,
    url,
    method: 'PUT',
    headers: { 'Content-Type': input.mime },
    expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
  };
}

/**
 * POST /posts/:id/media/complete: checks the upload (uploader, size, type, a readable
 * image) and writes it to the post's folder. A cover is set on the post at once (the
 * one it replaces goes); an image is the editor's to place. The raw upload always goes.
 */
export async function completePostUpload(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  postId: string,
  input: PostMediaCompleteInput,
  now = new Date(),
): Promise<PostMediaResult> {
  const { post, club, actor: uploader } = await postForWriting(db, actor, postId);

  const upload = parseUploadKey(input.key);
  if (!upload || upload.purpose !== UPLOAD_PURPOSE[input.purpose]) {
    throw new AppError('VALIDATION_ERROR', 'Not an upload key for this purpose');
  }
  if (upload.userId !== uploader.userId) {
    throw new AppError('FORBIDDEN', 'This upload belongs to someone else');
  }

  const info = await storage.head('private', input.key);
  if (!info) throw new AppError('UPLOAD_NOT_FOUND', 'Nothing was uploaded with this key');

  try {
    if (info.bytes > PROFILE_MEDIA_MAX_BYTES || !isAcceptedType(info.contentType)) {
      throw new AppError('UPLOAD_INVALID', 'The file type or size is not accepted');
    }
    const original = await storage.get('private', input.key);
    if (!original) throw new AppError('UPLOAD_NOT_FOUND', 'Nothing was uploaded with this key');

    let processed: Buffer;
    try {
      processed =
        input.purpose === 'cover'
          ? await processPostCover(original)
          : await processPostImage(original);
    } catch {
      throw new AppError('UPLOAD_INVALID', 'The file is not a readable image');
    }

    const publicKey = postImageKey(post.id, sha8(processed));
    await storage.put({
      bucket: 'public',
      key: publicKey,
      body: processed,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE,
    });
    const url = publicAssetUrl(publicKey) ?? '';

    if (input.purpose === 'image') {
      return { url, updatedAt: post.updatedAt.toISOString() };
    }

    const updated = await updatePostById(db, post.id, { coverKey: publicKey, updatedAt: now });
    if (!updated) throw new AppError('NOT_FOUND', 'Post not found');
    if (post.coverKey && post.coverKey !== publicKey) {
      await removeImageIfUnused(storage, post.coverKey, updated);
    }
    if (updated.status === 'published') {
      revalidator.notify({
        type: 'post',
        clubSlug: club.slug,
        inMagazine: inMagazine(updated, club),
      });
    }
    return { url, updatedAt: updated.updatedAt.toISOString() };
  } finally {
    await storage.delete('private', input.key);
  }
}
