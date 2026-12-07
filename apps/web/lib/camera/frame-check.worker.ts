/// <reference lib="webworker" />
import { analyzeFrame, detectQuad, QUAD_PARAMS } from '@tuval/shared';

import type { FrameCheckRequest, FrameCheckResult } from './frame-check';
import { bitmapPixels } from './frame-pixels';

/**
 * The live checks off the page's thread (ROADMAP 12.2): the app's own analysis and corner
 * detection (packages/shared/src/camera), on a small frame the page hands over: its pixels,
 * or a bitmap drawn here at the frame's size.
 */
let context: OffscreenCanvasRenderingContext2D | null = null;

function drawingContext(): OffscreenCanvasRenderingContext2D {
  const made = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  if (!made) throw new Error('no 2d context');
  return made;
}

self.onmessage = (event: MessageEvent<FrameCheckRequest>) => {
  const request = event.data;
  const { id, width, height } = request;
  const started = performance.now();
  let result: FrameCheckResult;
  try {
    const data =
      'pixels' in request
        ? new Uint8Array(request.pixels)
        : new Uint8Array(
            bitmapPixels(request.bitmap, width, height, (context ??= drawingContext())).buffer,
          );
    const metrics = analyzeFrame(data, width, height, width * 4, 'rgba');
    const found = detectQuad(data, width, height, width * 4, 'rgba', QUAD_PARAMS);
    result = {
      id,
      metrics,
      corners: found ? [...found.corners] : null,
      confidence: found?.confidence ?? 0,
      ms: performance.now() - started,
    };
  } catch (error) {
    result = { id, metrics: null, corners: null, confidence: 0, ms: 0, error: String(error) };
  }
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(result);
};
