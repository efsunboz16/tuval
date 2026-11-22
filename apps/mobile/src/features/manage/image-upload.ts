// Pictures the app sends for pages, not artworks: the profile photo (ROADMAP 8.6), a
// club's logo and cover, a post's or competition's cover (8.7). All go the web's way:
// a presigned PUT straight to storage, then a "complete" call where the API re-encodes
// the file (metadata removed). The phone only crops it and shrinks it first.
import { PROFILE_MEDIA_MAX_BYTES } from '@tuval/shared';
import { File } from 'expo-file-system';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Far above what the API keeps, and small enough to send quickly. */
const MAX_EDGE = 2000;

export interface UploadTicket {
  key: string;
  url: string;
  headers: Record<string, string>;
}

/** A typed-client answer, read as plain status and body. */
interface Answer {
  status: number;
  json(): Promise<unknown>;
}

export interface ImageUploadSteps {
  /** Asks for the presigned PUT (`.../media/upload-url`). */
  ticket: (request: { mime: 'image/jpeg'; bytes: number }) => Promise<Answer>;
  /** Tells the API the file is there (`.../media/complete`). */
  complete: (key: string) => Promise<Answer>;
  /** Longest edge kept; 1024 for an avatar. */
  maxEdge?: number;
}

/** Opens the photo library with a fixed crop; null when nothing was picked. */
export async function pickImage(aspect: [number, number]): Promise<string | null> {
  const result = await launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect,
    quality: 1,
  });
  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0].uri;
}

/** Shrinks, sends and completes the picked image; throws when any step fails. */
export async function uploadImage(uri: string, steps: ImageUploadSteps): Promise<void> {
  const maxEdge = steps.maxEdge ?? MAX_EDGE;
  let image = await ImageManipulator.manipulate(uri).renderAsync();
  const longEdge = Math.max(image.width, image.height);
  if (longEdge > maxEdge) {
    const scale = maxEdge / longEdge;
    image = await ImageManipulator.manipulate(image)
      .resize({ width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
      .renderAsync();
  }
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  const file = new File(saved.uri);
  try {
    const bytes = file.size;
    if (!bytes || bytes > PROFILE_MEDIA_MAX_BYTES) throw new Error('Image too large');

    const ticketRes = await steps.ticket({ mime: 'image/jpeg', bytes });
    if (ticketRes.status !== 200) throw new Error(`upload-url ${ticketRes.status}`);
    const ticket = (await ticketRes.json()) as UploadTicket;

    const put = await file.upload(ticket.url, { httpMethod: 'PUT', headers: ticket.headers });
    if (put.status < 200 || put.status >= 300) throw new Error(`PUT ${put.status}`);

    const done = await steps.complete(ticket.key);
    if (done.status !== 200) throw new Error(`complete ${done.status}`);
  } finally {
    if (file.exists) file.delete();
  }
}
