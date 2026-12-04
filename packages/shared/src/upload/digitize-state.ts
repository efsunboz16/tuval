// Server digitization on the client's side (ROADMAP 9.4, 12.1, DIGITIZATION.md §5): the rules of
// the review screen, apart from React and the network so they can be tested in Node.
import type { DigitizationState, DigitizeCorners, DigitizeIssueCode } from '../schemas';

import type { Quad } from './homography';

/** How often the screen asks how the run is going. */
export const DIGITIZE_POLL_MS = 1500;
/**
 * The worker gives a run two minutes in all (two attempts); past this the artist is
 * offered the phone's own correction instead of waiting longer.
 */
export const DIGITIZE_TIMEOUT_MS = 90_000;

/**
 * Why the server path stopped; each has a line in tr.json (`upload.review.fallback`).
 * `unavailable`: no server digitization here; the phone takes over without asking.
 */
export type FallbackReason = 'unavailable' | 'offline' | 'failed' | 'timeout';

export type RunVerdict = 'wait' | 'done' | FallbackReason;

/** What to do with a polled run: keep waiting, show it, or offer the fallback. */
export function verdictOf(state: DigitizationState, startedAt: number, now: number): RunVerdict {
  if (state.state === 'done' && state.result && state.imageUrl) return 'done';
  if (state.state === 'failed') return 'failed';
  return now - startedAt > DIGITIZE_TIMEOUT_MS ? 'timeout' : 'wait';
}

/** An HTTP answer the server path cannot go on from. */
export function fallbackOfStatus(status: number, code: string | null): FallbackReason {
  if (code === 'DIGITIZER_UNAVAILABLE') return 'unavailable';
  return status >= 500 || status === 429 ? 'offline' : 'failed';
}

export function quadOfCorners(corners: DigitizeCorners): Quad {
  const [tl, tr, br, bl] = corners.map(([x, y]) => ({ x, y }));
  return [tl!, tr!, br!, bl!];
}

export function cornersOfQuad(quad: Quad): DigitizeCorners {
  const [tl, tr, br, bl] = quad.map((p) => [Math.round(p.x), Math.round(p.y)] as [number, number]);
  return [tl!, tr!, br!, bl!];
}

/** The issue codes to explain, each once, in the order the server gave them. */
export function issueCodes(state: DigitizationState | null): DigitizeIssueCode[] {
  const codes = state?.result?.quality.issues.map((issue) => issue.code) ?? [];
  return [...new Set(codes)];
}

export interface CompareLayout {
  /** The box on screen, already turned. */
  width: number;
  height: number;
  /** Each image before the turn, centred in the box, then rotated by `degrees`. */
  image: { width: number; height: number; left: number; top: number };
  degrees: number;
}

/**
 * Where the before/after images go: the result's shape, turned `quarterTurns` times,
 * as large as fits in `space`. Both images are drawn the same way, so the slider's line
 * cuts them at the same place.
 */
export function compareLayout(
  result: { width: number; height: number },
  quarterTurns: number,
  space: { width: number; height: number },
): CompareLayout {
  const turns = ((quarterTurns % 4) + 4) % 4;
  const sideways = turns % 2 === 1;
  const shown = sideways
    ? { width: result.height, height: result.width }
    : { width: result.width, height: result.height };
  const scale = Math.min(space.width / shown.width, space.height / shown.height);
  const width = Math.max(1, Math.floor(shown.width * scale));
  const height = Math.max(1, Math.floor(shown.height * scale));
  const image = sideways ? { width: height, height: width } : { width, height };
  return {
    width,
    height,
    image: { ...image, left: (width - image.width) / 2, top: (height - image.height) / 2 },
    degrees: turns * 90,
  };
}
