import {
  PROFILE_MEDIA_MAX_BYTES,
  PROFILE_MEDIA_TYPES,
  type PostMediaPurpose,
  type PostMediaResult,
  type ProfileMediaType,
} from '@tuval/shared';

import { api } from '@/lib/api';

/**
 * A post's cover or an image for its text (ROADMAP 6.5), the profile image flow: a
 * presigned PUT straight to storage, then the API checks and re-encodes the file.
 */

export type PostUploadError = 'wrongType' | 'tooLarge' | 'unreadable' | 'tooMany' | 'failed';

function isAcceptedType(type: string): type is ProfileMediaType {
  return PROFILE_MEDIA_TYPES.some((accepted) => accepted === type);
}

export async function uploadPostImage(
  postId: string,
  purpose: PostMediaPurpose,
  file: File,
): Promise<PostMediaResult | { error: PostUploadError }> {
  const mime = file.type;
  if (!isAcceptedType(mime)) return { error: 'wrongType' };
  if (file.size > PROFILE_MEDIA_MAX_BYTES) return { error: 'tooLarge' };
  try {
    const media = api.posts[':id'].media;
    const ticketRes = await media['upload-url'].$post({
      param: { id: postId },
      json: { purpose, mime, bytes: file.size },
    });
    if (ticketRes.status === 429) return { error: 'tooMany' };
    if (!ticketRes.ok) return { error: 'failed' };
    const ticket = await ticketRes.json();

    const put = await fetch(ticket.url, {
      method: ticket.method,
      headers: ticket.headers,
      body: file,
    });
    if (!put.ok) return { error: 'failed' };

    const done = await media.complete.$post({
      param: { id: postId },
      json: { purpose, key: ticket.key },
    });
    const status: number = done.status;
    if (status === 422) return { error: 'unreadable' };
    if (status === 429) return { error: 'tooMany' };
    if (done.status !== 200) return { error: 'failed' };
    return await done.json();
  } catch {
    return { error: 'failed' };
  }
}

/** What the file input accepts. */
export const POST_IMAGE_ACCEPT = PROFILE_MEDIA_TYPES.join(',');
