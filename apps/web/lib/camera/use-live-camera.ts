'use client';

import {
  blocksAutoShot,
  blocksBurstFrame,
  frameIssues,
  framingIssues,
  SETTLE_WINDOW,
  settledIssues,
  smoothQuad,
  steadyProgress,
  toUpright,
  trackSteadiness,
  type FramingCode,
  type LiveIssueCode,
  type Smoothed,
  type Steadiness,
  type Upright,
} from '@tuval/shared';
import { useEffect, useRef, useState, type RefObject } from 'react';

import { startFrameChecker, type FrameCheckRequest } from './frame-check';
import { canSendBitmaps } from './frame-pixels';

/** Four looks a second, as in the app: enough to follow a hand. */
const CHECK_EVERY_MS = 250;
/** The analysed frame's long side, as the app's VGA stream. */
const ANALYSIS_LONG_SIDE = 640;

export type CameraProblem = 'denied' | 'unsupported' | 'busy' | 'failed';

export interface LiveQuad extends Upright {
  confidence: number;
  /** When it was seen (ms since epoch): a suggestion must be fresh at the shot. */
  at: number;
}

export interface LiveCamera {
  /** The camera's picture, for the page's `<video>` (the looks read it from there). */
  stream: MediaStream | null;
  problem: CameraProblem | null;
  /** Settled over the last few looks, in display order. */
  issues: LiveIssueCode[];
  framing: FramingCode[];
  /** The work's quad in the latest look (upright picture, normalized), or null. */
  quad: LiveQuad | null;
  /** 0..1 of the way to a quad still enough for the automatic shot. */
  steady: number;
  /** A work in the picture, sharp, lit and not touching the edges: the shot may go. */
  shootable: boolean;
}

/** Whether this browser can show a live camera at all. */
export function canUseLiveCamera(): boolean {
  return typeof navigator !== 'undefined' && 'getUserMedia' in (navigator.mediaDevices ?? {});
}

function problemOf(error: unknown): CameraProblem {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'unsupported';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'failed';
}

const sameCodes = <T>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((code, i) => code === b[i]);

/**
 * The guided camera in the browser (ROADMAP 12.2; the app's `use-frame-checks`): the back
 * camera at its highest 4:3 resolution for `video`, and four times a second a small copy of
 * the picture looked at off the page's thread with the app's own checks and corner
 * detection. When the work has held still long enough `onSteady` is called, if `auto`.
 */
export function useLiveCamera({
  video,
  active,
  auto,
  onSteady,
}: {
  /** The `<video>` showing `stream`; the page puts the stream in it. */
  video: RefObject<HTMLVideoElement | null>;
  active: boolean;
  auto: boolean;
  /** With the quad the shot was decided on, fresher than the last render's. */
  onSteady: (quad: LiveQuad) => void;
}): LiveCamera {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [issues, setIssues] = useState<LiveIssueCode[]>([]);
  const [framing, setFraming] = useState<FramingCode[]>([]);
  const [quad, setQuad] = useState<LiveQuad | null>(null);
  const [steady, setSteady] = useState(0);

  // Read by the looks without restarting the camera when they change.
  const autoRef = useRef(auto);
  const steadyRef = useRef(onSteady);
  useEffect(() => {
    autoRef.current = auto;
    steadyRef.current = onSteady;
  }, [auto, onSteady]);

  useEffect(() => {
    if (!active) return;
    let live = true;
    let opened: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const checker = startFrameChecker();
    const bitmaps = canSendBitmaps();
    const canvas = bitmaps ? null : document.createElement('canvas');
    const context = canvas?.getContext('2d', { willReadFrequently: true }) ?? null;
    let looking = false;
    let id = 0;
    let recent: LiveIssueCode[][] = [];
    let smoothed: Smoothed | null = null;
    let steadiness: Steadiness | null = null;

    /** A small copy of the picture: a bitmap for the worker to read, or its pixels. */
    async function grab(
      element: HTMLVideoElement,
      width: number,
      height: number,
    ): Promise<FrameCheckRequest | null> {
      if (bitmaps) {
        const bitmap = await createImageBitmap(element, {
          resizeWidth: width,
          resizeHeight: height,
          resizeQuality: 'low',
        });
        return { id: ++id, width, height, bitmap };
      }
      if (!canvas || !context) return null;
      canvas.width = width;
      canvas.height = height;
      context.drawImage(element, 0, 0, width, height);
      return {
        id: ++id,
        width,
        height,
        pixels: context.getImageData(0, 0, width, height).data.buffer,
      };
    }

    async function look() {
      const element = video.current;
      if (!live || looking || !element || document.hidden) return;
      const { videoWidth: vw, videoHeight: vh } = element;
      if (element.readyState < 2 || vw === 0 || vh === 0) return;
      const scale = ANALYSIS_LONG_SIDE / Math.max(vw, vh);
      const width = Math.round(vw * scale);
      const height = Math.round(vh * scale);
      looking = true;
      let result;
      try {
        const frame = await grab(element, width, height);
        result = frame ? await checker.check(frame) : null;
      } catch {
        // A frame the browser could not hand over (the video between sizes): the next look.
        result = null;
      } finally {
        looking = false;
      }
      if (!live || !result?.metrics) return;

      recent = [...recent.slice(-(SETTLE_WINDOW - 1)), frameIssues(result.metrics)];
      const settled = settledIssues(recent);
      setIssues((previous) => (sameCodes(previous, settled) ? previous : settled));

      // The browser hands the picture over upright already.
      const upright = result.corners ? toUpright(result.corners, width, height, 'up') : null;
      smoothed = smoothQuad(smoothed, upright?.points ?? null);
      const now = Date.now();
      const seen: LiveQuad | null = smoothed
        ? {
            points: smoothed.points,
            aspect: width / height,
            confidence: upright ? result.confidence : 0,
            at: now,
          }
        : null;
      setQuad(seen);
      steadiness = trackSteadiness(steadiness, seen?.points ?? null, now);
      const progress = seen ? steadyProgress(steadiness, now) : 0;
      setSteady(progress);
      const codes = seen ? framingIssues(seen.points, seen.aspect) : [];
      setFraming((previous) => (sameCodes(previous, codes) ? previous : codes));

      const shootable =
        seen !== null && !settled.some(blocksBurstFrame) && !codes.some(blocksAutoShot);
      if (seen && autoRef.current && shootable && progress >= 1) {
        // The next shot starts its own still spell.
        steadiness = null;
        steadyRef.current(seen);
      }
    }

    async function open() {
      try {
        opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          // The back camera, as large as it goes: the photo may come from the video.
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 4096 },
            height: { ideal: 3072 },
          },
        });
      } catch (error) {
        if (live) setProblem(problemOf(error));
        return;
      }
      if (!live) {
        for (const track of opened.getTracks()) track.stop();
        return;
      }
      setStream(opened);
      timer = setInterval(() => void look(), CHECK_EVERY_MS);
    }

    void open();
    return () => {
      live = false;
      clearInterval(timer);
      checker.close();
      for (const track of opened?.getTracks() ?? []) track.stop();
    };
  }, [active, video]);

  const shootable =
    stream !== null &&
    quad !== null &&
    !issues.some(blocksBurstFrame) &&
    !framing.some(blocksAutoShot);

  return { stream, problem, issues, framing, quad, steady, shootable };
}
