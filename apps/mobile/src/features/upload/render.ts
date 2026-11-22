// Turns the photo into the digitized JPEG the API takes (ARCHITECTURE.md §8.3): upright,
// perspective corrected, long edge ≤ 4096 px, quality 0.92, sRGB.
import {
  FilterMode,
  ImageFormat,
  MipmapMode,
  Skia,
  type SkImage,
} from '@shopify/react-native-skia';
import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { warpOf, type Quad } from './homography';

export const OUTPUT_MAX_EDGE = 4096;
const OUTPUT_QUALITY = 92;
/** Room to keep detail when the work fills only part of the frame, without huge bitmaps. */
const SOURCE_MAX_EDGE = 5120;

export interface SourceImage {
  uri: string;
  width: number;
  height: number;
}

export interface RenderedImage extends SourceImage {
  bytes: number;
  sha256: string;
  mime: 'image/jpeg';
}

/**
 * The picked or captured photo as an upright JPEG: EXIF orientation applied, HEIC turned
 * into JPEG, and very large photos brought down to a size the phone can warp.
 */
export async function normalizePhoto(uri: string): Promise<SourceImage> {
  let image = await ImageManipulator.manipulate(uri).renderAsync();
  const longEdge = Math.max(image.width, image.height);
  if (longEdge > SOURCE_MAX_EDGE) {
    const scale = SOURCE_MAX_EDGE / longEdge;
    image = await ImageManipulator.manipulate(image)
      .resize({ width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
      .renderAsync();
  }
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

async function loadImage(uri: string): Promise<SkImage> {
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
  if (!image) throw new Error('Could not decode the photo');
  return image;
}

/** Draws the quad of the photo as an upright rectangle; null for an impossible quad. */
function warp(image: SkImage, quad: Quad, quarterTurns: number, maxEdge: number): SkImage | null {
  const plan = warpOf(quad, quarterTurns, maxEdge);
  if (!plan) return null;
  // A CPU surface: large photos can be bigger than the GPU's largest texture.
  const surface = Skia.Surface.Make(plan.width, plan.height);
  if (!surface) throw new Error('Could not allocate the output image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('white'));
  canvas.concat(Skia.Matrix([...plan.matrix]));
  const whole = Skia.XYWHRect(0, 0, image.width(), image.height());
  canvas.drawImageRectOptions(image, whole, whole, FilterMode.Linear, MipmapMode.Linear, null);
  surface.flush();
  return surface.makeImageSnapshot();
}

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** The final file for the queue, written to the cache folder (the queue moves it). */
export async function renderArtwork(
  source: SourceImage,
  quad: Quad,
  quarterTurns: number,
): Promise<RenderedImage | null> {
  const image = await loadImage(source.uri);
  const result = warp(image, quad, quarterTurns, OUTPUT_MAX_EDGE);
  if (!result) return null;
  const bytes = result.encodeToBytes(ImageFormat.JPEG, OUTPUT_QUALITY);
  const file = new File(Paths.cache, `artwork-${Date.now()}.jpg`);
  file.create({ overwrite: true });
  file.writeSync(bytes);
  return {
    uri: file.uri,
    width: result.width(),
    height: result.height(),
    bytes: bytes.byteLength,
    sha256: hex(await digest(CryptoDigestAlgorithm.SHA256, new Uint8Array(bytes))),
    mime: 'image/jpeg',
  };
}

/** A small version of the result for the edit screen's preview, as a data URI. */
export async function previewArtwork(
  source: SourceImage,
  quad: Quad,
  quarterTurns: number,
): Promise<{ uri: string; width: number; height: number } | null> {
  const image = await loadImage(source.uri);
  const result = warp(image, quad, quarterTurns, 1024);
  if (!result) return null;
  return {
    uri: `data:image/jpeg;base64,${result.encodeToBase64(ImageFormat.JPEG, 85)}`,
    width: result.width(),
    height: result.height(),
  };
}
