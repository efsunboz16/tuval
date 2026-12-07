import { analyzeFrame, detectQuad, QUAD_PARAMS, type FrameMetrics } from '@tuval/shared';

import { bitmapPixels } from './frame-pixels';

/**
 * One small frame to look at, `width` × `height`: its RGBA pixels (`width * 4` bytes a row),
 * or a bitmap of the picture that the worker draws at that size and reads itself.
 */
export type FrameCheckRequest = { id: number; width: number; height: number } & (
  { pixels: ArrayBuffer } | { bitmap: ImageBitmap }
);

export interface FrameCheckResult {
  id: number;
  metrics: FrameMetrics | null;
  /** The work's corners in the frame's pixels, TL TR BR BL, or null. */
  corners: number[] | null;
  confidence: number;
  ms: number;
  error?: string;
}

export interface FrameChecker {
  check: (request: FrameCheckRequest) => Promise<FrameCheckResult>;
  close: () => void;
}

function drawingContext(): CanvasRenderingContext2D {
  const made = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!made) throw new Error('no 2d context');
  return made;
}

/** The same looks on the page's own thread: for a browser that cannot start the worker. */
function inline(): FrameChecker {
  let context: CanvasRenderingContext2D | null = null;
  return {
    check: (request) => {
      const { id, width, height } = request;
      let data: Uint8Array;
      try {
        data =
          'pixels' in request
            ? new Uint8Array(request.pixels)
            : new Uint8Array(
                bitmapPixels(request.bitmap, width, height, (context ??= drawingContext())).buffer,
              );
      } catch {
        return Promise.resolve({ id, metrics: null, corners: null, confidence: 0, ms: 0 });
      }
      const started = performance.now();
      const metrics = analyzeFrame(data, width, height, width * 4, 'rgba');
      const found = detectQuad(data, width, height, width * 4, 'rgba', QUAD_PARAMS);
      return Promise.resolve({
        id,
        metrics,
        corners: found ? [...found.corners] : null,
        confidence: found?.confidence ?? 0,
        ms: performance.now() - started,
      });
    },
    close: () => undefined,
  };
}

/**
 * Looks at frames in a Web Worker (ROADMAP 12.2), so the preview and the page stay smooth;
 * one look at a time, the caller skips frames while one is under way.
 */
export function startFrameChecker(): FrameChecker {
  let worker: Worker;
  try {
    worker = new Worker(new URL('./frame-check.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return inline();
  }
  const waiting = new Map<number, (result: FrameCheckResult) => void>();
  // A worker that does not load (an old browser, a blocked script) hands over to the page.
  let fallback: FrameChecker | null = null;
  worker.onerror = () => {
    fallback = inline();
    for (const [id, resolve] of waiting) {
      resolve({ id, metrics: null, corners: null, confidence: 0, ms: 0 });
    }
    waiting.clear();
    worker.terminate();
  };
  worker.onmessage = (event: MessageEvent<FrameCheckResult>) => {
    waiting.get(event.data.id)?.(event.data);
    waiting.delete(event.data.id);
  };
  return {
    check: (request) =>
      fallback
        ? fallback.check(request)
        : new Promise((resolve) => {
            waiting.set(request.id, resolve);
            worker.postMessage(request, ['pixels' in request ? request.pixels : request.bitmap]);
          }),
    close: () => {
      worker.terminate();
      waiting.clear();
    },
  };
}
