import { useCallback, useMemo, useRef, useState } from 'react';
import {
  CommonResolutions,
  useFrameOutput,
  type CameraFrameOutput,
  type Frame,
} from 'react-native-vision-camera';
import { scheduleOnRN } from 'react-native-worklets';

import {
  analyzeFrame,
  frameIssues,
  SETTLE_WINDOW,
  settledIssues,
  type FrameMetrics,
  type LiveIssueCode,
} from './frame-quality';
import { smoothQuad, type Smoothed } from './framing';
import { toUpright, type FrameOrientation, type Upright } from './frame-space';
import { detectQuad, QUAD_PARAMS } from './quad-detect';

/** Four looks a second: enough to follow a hand, cheap on the camera thread. */
const CHECK_EVERY_MS = 250;

export interface FrameChecks {
  output: CameraFrameOutput;
  /** Settled over the last few looks, in display order. */
  issues: LiveIssueCode[];
  /** The latest raw numbers, for tuning the thresholds on a phone (dev overlay). */
  metrics: FrameMetrics | null;
  /** Development only: the frames' format and first bytes, to check how they are read. */
  frameInfo: string | null;
  /** The work's quad in the latest look (upright picture, normalized), or null. */
  quad: LiveQuad | null;
}

export interface LiveQuad extends Upright {
  confidence: number;
  /** When it was seen (ms since epoch): a suggestion must be fresh at the shot. */
  at: number;
}

const sameIssues = (a: readonly LiveIssueCode[], b: readonly LiveIssueCode[]) =>
  a.length === b.length && a.every((code, i) => code === b[i]);

/**
 * The live checks before the shot (DIGITIZATION.md §3.4): a small RGB stream beside the
 * photo output, looked at a few times a second on the camera's own thread.
 */
export function useFrameChecks(): FrameChecks {
  const recent = useRef<LiveIssueCode[][]>([]);
  const [issues, setIssues] = useState<LiveIssueCode[]>([]);
  const [metrics, setMetrics] = useState<FrameMetrics | null>(null);
  const [frameInfo, setFrameInfo] = useState<string | null>(null);
  const [quad, setQuad] = useState<LiveQuad | null>(null);
  const smoothed = useRef<Smoothed | null>(null);

  const onQuad = useCallback(
    (
      corners: number[] | null,
      confidence: number,
      width: number,
      height: number,
      orientation: FrameOrientation,
      at: number,
    ) => {
      // Upright first, then smoothed over the last looks: steadier on screen and for the
      // automatic shot than one look's grid cells.
      const upright = corners ? toUpright(corners, width, height, orientation) : null;
      smoothed.current = smoothQuad(smoothed.current, upright?.points ?? null);
      const shown = smoothed.current;
      setQuad((previous) =>
        shown
          ? {
              points: shown.points,
              aspect: upright?.aspect ?? previous?.aspect ?? 0.75,
              confidence: upright ? confidence : (previous?.confidence ?? 0),
              at,
            }
          : null,
      );
    },
    [],
  );

  const onMetrics = useCallback((next: FrameMetrics, info: string) => {
    recent.current = [...recent.current.slice(-(SETTLE_WINDOW - 1)), frameIssues(next)];
    const settled = settledIssues(recent.current);
    setIssues((previous) => (sameIssues(previous, settled) ? previous : settled));
    if (__DEV__) {
      setMetrics(next);
      setFrameInfo(info);
    }
  }, []);

  const [detectMs, setDetectMs] = useState<number | null>(null);
  const onDetectMs = useCallback((ms: number) => {
    if (__DEV__) setDetectMs(ms);
  }, []);
  const onQuadUnavailable = useCallback((reason: string) => {
    setQuad(null);
    if (__DEV__) console.warn(`Live corner detection is off: ${reason}`);
  }, []);
  // The camera thread's state outlives this screen; a new screen starts it afresh.
  const session = useMemo(() => Math.random(), []);

  const onUnavailable = useCallback((reason: string) => {
    setIssues([]);
    if (__DEV__) console.warn(`Live camera checks are off: ${reason}`);
  }, []);

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      // The camera thread's own global: a worklet cannot change what it closes over.
      // Only what the body names reaches the camera thread (not default parameter values,
      // nor __DEV__), so the parameters are passed in full.
      const g = globalThis as {
        __tuvalChecks?: { session: number; at: number; off: boolean; quadOff: boolean };
      };
      if (g.__tuvalChecks?.session !== session) {
        g.__tuvalChecks = { session, at: 0, off: false, quadOff: false };
      }
      const state = g.__tuvalChecks;
      const now = Date.now();
      try {
        if (state.off) return;
        if (now - state.at < CHECK_EVERY_MS) return;
        state.at = now;
        if (!frame.isValid || frame.isPlanar || !frame.hasPixelBuffer) return;
        const layout = frame.pixelFormat === 'rgb-rgb-8-bit' ? 'rgb' : 'rgba';
        const pixels = new Uint8Array(frame.getPixelBuffer());
        try {
          const result = analyzeFrame(pixels, frame.width, frame.height, frame.bytesPerRow, layout);
          const info =
            `${frame.pixelFormat} ${frame.width}×${frame.height} row ${frame.bytesPerRow} ` +
            `len ${pixels.length} ${frame.orientation} [${Array.from(pixels.subarray(0, 8)).join(',')}]`;
          scheduleOnRN(onMetrics, result, info);
        } catch (error) {
          // A phone whose frames cannot be read: no checks, but the camera keeps working.
          // Once, not on every frame.
          state.off = true;
          scheduleOnRN(onUnavailable, String(error));
          return;
        }

        // The work's corners (ROADMAP 9.6a), timed for the dev overlay. A failure here
        // turns only the corners off; the checks above go on.
        if (state.quadOff) return;
        try {
          const started = Date.now();
          const found = detectQuad(
            pixels,
            frame.width,
            frame.height,
            frame.bytesPerRow,
            layout,
            QUAD_PARAMS,
          );
          scheduleOnRN(
            onQuad,
            found ? [...found.corners] : null,
            found ? found.confidence : 0,
            frame.width,
            frame.height,
            frame.orientation,
            now,
          );
          scheduleOnRN(onDetectMs, Date.now() - started);
        } catch (error) {
          state.quadOff = true;
          const stack =
            error instanceof Error && error.stack
              ? `
${error.stack}`
              : '';
          scheduleOnRN(onQuadUnavailable, `${String(error)}${stack}`);
        }
      } finally {
        frame.dispose();
      }
    },
    [session, onMetrics, onUnavailable, onQuad, onDetectMs, onQuadUnavailable],
  );

  const output = useFrameOutput({
    targetResolution: CommonResolutions.VGA_4_3,
    pixelFormat: 'rgb',
    onFrame,
    // Frames skipped while a look is running are expected, not worth a warning.
    onFrameDropped: () => undefined,
  });

  return {
    output,
    issues,
    metrics,
    frameInfo: frameInfo && detectMs !== null ? `${frameInfo} · quad ${detectMs} ms` : frameInfo,
    quad,
  };
}
