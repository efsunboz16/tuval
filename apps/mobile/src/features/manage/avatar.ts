// The profile photo (ROADMAP 8.6): the API re-encodes it to 512×512 and puts it on the
// profile. The phone crops it square (in the picker) and shrinks it.
import { api } from '@/lib/api';

import { uploadImage } from './image-upload';

/** Uploads the picked (already square-cropped) photo; throws when any step fails. */
export function uploadAvatar(uri: string): Promise<void> {
  return uploadImage(uri, {
    maxEdge: 1024,
    ticket: ({ mime, bytes }) =>
      api.me.media['upload-url'].$post({ json: { purpose: 'avatar', mime, bytes } }),
    complete: (key) => api.me.media.complete.$post({ json: { purpose: 'avatar', key } }),
  });
}
