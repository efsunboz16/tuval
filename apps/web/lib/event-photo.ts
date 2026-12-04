import { sha256Hex, type ArtworkFile } from '@tuval/shared';

/**
 * A photo taken or chosen in the browser: a live event's (ROADMAP 11.6, EVENTS.md §9) or a
 * work added from the web (12.1). The photo is drawn once, upright as the camera held it
 * (browsers apply the EXIF orientation when drawing), and encoded again as JPEG: the frame
 * the server digitizes, no longer than the iPhone canvas limit allows, and for a live
 * event a small copy that stands in until the server's image is done. Encoding again also drops the EXIF block, the location with it, and
 * turns an iPhone's HEIC into JPEG.
 */

/** The digitizer reads the frame at this long side or less. */
export const RAW_LONG_SIDE = 3200;
/** The stand-in on the stage and in the organiser's list. */
export const PREVIEW_LONG_SIDE = 1600;

export interface PreparedImage {
  blob: Blob;
  file: ArtworkFile;
  /** For showing it on the page before it is sent. */
  url: string;
}

export interface PreparedPhoto {
  raw: PreparedImage;
  preview: PreparedImage;
}

export class PhotoUnreadable extends Error {
  constructor() {
    super('the photo could not be read');
    this.name = 'PhotoUnreadable';
  }
}

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  // `crypto.subtle` only exists on secure pages; a rehearsal over the local network is not.
  if (globalThis.crypto?.subtle) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256Hex(bytes);
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new PhotoUnreadable();
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function encode(image: HTMLImageElement, longSide: number, quality: number) {
  const scale = Math.min(1, longSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new PhotoUnreadable();
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality),
  );
  // Free the canvas's memory at once: phones hold few of these.
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new PhotoUnreadable();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    blob,
    url: URL.createObjectURL(blob),
    file: {
      mime: 'image/jpeg' as const,
      bytes: blob.size,
      width,
      height,
      sha256: await digest(bytes),
    },
  };
}

/** The frame and its small copy, ready to send. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const image = await loadImage(file);
  const raw = await encode(image, RAW_LONG_SIDE, 0.92);
  const preview = await encode(image, PREVIEW_LONG_SIDE, 0.85);
  return { raw, preview };
}

/** The frame alone, for a work added from the browser (ROADMAP 12.1): the server digitizes it. */
export async function prepareFrame(file: File): Promise<PreparedImage> {
  return encode(await loadImage(file), RAW_LONG_SIDE, 0.92);
}

/** Lets go of the page's copy of a frame once it is no longer shown. */
export function releaseFrame(frame: PreparedImage | null) {
  if (frame) URL.revokeObjectURL(frame.url);
}

/** Lets go of the page's copies once they are no longer shown. */
export function releasePhoto(photo: PreparedPhoto | null) {
  if (!photo) return;
  URL.revokeObjectURL(photo.raw.url);
  URL.revokeObjectURL(photo.preview.url);
}
