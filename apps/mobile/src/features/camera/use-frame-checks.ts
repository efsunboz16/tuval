import { useCallback, useRef, useState } from 'react';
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

  const onMetrics = useCallback((next: FrameMetrics, info: string) => {
    recent.current = [...recent.current.slice(-(SETTLE_WINDOW - 1)), frameIssues(next)];
    const settled = settledIssues(recent.current);
    setIssues((previous) => (sameIssues(previous, settled) ? previous : settled));
    if (__DEV__) {
      setMetrics(next);
      setFrameInfo(info);
    }
  }, []);

  const onUnavailable = useCallback((reason: string) => {
    setIssues([]);
    if (__DEV__) console.warn(`Live camera checks are off: ${reason}`);
  }, []);

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      // The camera thread's own global: a worklet cannot change what it closes over.
      const state = globalThis as { __tuvalFrameCheckAt?: number; __tuvalFrameCheckOff?: boolean };
      const now = Date.now();
      try {
        if (state.__tuvalFrameCheckOff) return;
        if (now - (state.__tuvalFrameCheckAt ?? 0) < CHECK_EVERY_MS) return;
        state.__tuvalFrameCheckAt = now;
        if (!frame.isValid || frame.isPlanar || !frame.hasPixelBuffer) return;
        const layout = frame.pixelFormat === 'rgb-rgb-8-bit' ? 'rgb' : 'rgba';
        const pixels = new Uint8Array(frame.getPixelBuffer());
        const result = analyzeFrame(pixels, frame.width, frame.height, frame.bytesPerRow, layout);
        const info =
          `${frame.pixelFormat} ${frame.width}×${frame.height} row ${frame.bytesPerRow} ` +
          `len ${pixels.length} ${frame.orientation} [${Array.from(pixels.subarray(0, 8)).join(',')}]`;
        scheduleOnRN(onMetrics, result, info);
      } catch (error) {
        // A phone whose frames cannot be read: no checks, but the camera keeps working.
        // Once, not on every frame.
        state.__tuvalFrameCheckOff = true;
        scheduleOnRN(onUnavailable, String(error));
      } finally {
        frame.dispose();
      }
    },
    [onMetrics, onUnavailable],
  );

  const output = useFrameOutput({
    targetResolution: CommonResolutions.VGA_4_3,
    pixelFormat: 'rgb',
    onFrame,
    // Frames skipped while a look is running are expected, not worth a warning.
    onFrameDropped: () => undefined,
  });

  return { output, issues, metrics, frameInfo };
}
