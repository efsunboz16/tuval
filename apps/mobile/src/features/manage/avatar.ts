// The profile photo (ROADMAP 8.6), the same way as the web's: presigned PUT straight to
// storage, then POST /me/media/complete, where the API re-encodes it (512×512, metadata
// removed) and puts it on the profile. The phone only crops it square and shrinks it.
import { PROFILE_MEDIA_MAX_BYTES } from '@tuval/shared';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { api } from '@/lib/api';

/** Far above the 512 px the API keeps, and small enough to send quickly. */
const MAX_EDGE = 1024;

/** Uploads the picked (already square-cropped) photo; throws when any step fails. */
export async function uploadAvatar(uri: string): Promise<void> {
  let image = await ImageManipulator.manipulate(uri).renderAsync();
  const longEdge = Math.max(image.width, image.height);
  if (longEdge > MAX_EDGE) {
    const scale = MAX_EDGE / longEdge;
    image = await ImageManipulator.manipulate(image)
      .resize({ width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
      .renderAsync();
  }
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  const file = new File(saved.uri);
  try {
    const bytes = file.size;
    if (!bytes || bytes > PROFILE_MEDIA_MAX_BYTES) throw new Error('Photo too large');

    const ticketRes = await api.me.media['upload-url'].$post({
      json: { purpose: 'avatar', mime: 'image/jpeg', bytes },
    });
    const ticketStatus: number = ticketRes.status;
    if (ticketStatus !== 200) throw new Error(`upload-url ${ticketStatus}`);
    const ticket = (await ticketRes.json()) as {
      key: string;
      url: string;
      headers: Record<string, string>;
    };

    const put = await file.upload(ticket.url, { httpMethod: 'PUT', headers: ticket.headers });
    if (put.status < 200 || put.status >= 300) throw new Error(`PUT ${put.status}`);

    const done = await api.me.media.complete.$post({
      json: { purpose: 'avatar', key: ticket.key },
    });
    const doneStatus: number = done.status;
    if (doneStatus !== 200) throw new Error(`complete ${doneStatus}`);
  } finally {
    if (file.exists) file.delete();
  }
}
