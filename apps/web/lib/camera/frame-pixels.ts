/** RGBA pixels of a bitmap drawn at `width` × `height` on `context` (the bitmap is closed). */
export function bitmapPixels(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
): Uint8ClampedArray {
  context.canvas.width = width;
  context.canvas.height = height;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return context.getImageData(0, 0, width, height).data;
}

/**
 * Whether the picture can go to the worker as a bitmap: the page then only asks for a small
 * copy (`createImageBitmap`, off its thread) and the worker draws and reads it. Drawing a
 * 12 MP video into a canvas on the page took 80–450 ms a look on a phone (2026-12-07).
 */
export function canSendBitmaps(): boolean {
  return typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined';
}
