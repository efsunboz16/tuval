/**
 * Framing from the live quad (DIGITIZATION.md §3.3, §3.5; ROADMAP 9.6a): is the work at a
 * good distance and seen face on, and has it held still long enough for the automatic shot?
 * Points are the upright picture's, normalized (frame-space.ts).
 */

export type FramingCode = 'CLOSER' | 'FARTHER' | 'FACE_ON';

export interface FramingRules {
  /** Below this share of the picture the work is small in the photo. */
  minFill: number;
  /** Above it, or touching the picture's edge, no wall is left round it for light and colour. */
  maxFill: number;
  /** Closer than this to the picture's edge counts as touching it. */
  edgeMargin: number;
  /** Opposite sides differing more than this (longer / shorter) mean the phone is turned. */
  maxSideRatio: number;
}

/**
 * §3.3 asks for 70–90 %; a little looser, as the quad is a preview's estimate and the tips
 * screen asks to leave some wall round the work.
 */
export const FRAMING_RULES: FramingRules = {
  minFill: 0.45,
  maxFill: 0.92,
  edgeMargin: 0.015,
  maxSideRatio: 1.18,
};

function area(p: readonly number[], aspect: number): number {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s +=
      (p[2 * i] ?? 0) * aspect * (p[2 * j + 1] ?? 0) -
      (p[2 * j] ?? 0) * aspect * (p[2 * i + 1] ?? 0);
  }
  return Math.abs(s) / 2;
}

const side = (p: readonly number[], aspect: number, i: number) => {
  const j = (i + 1) % 4;
  return Math.hypot(
    ((p[2 * j] ?? 0) - (p[2 * i] ?? 0)) * aspect,
    (p[2 * j + 1] ?? 0) - (p[2 * i + 1] ?? 0),
  );
};

/** What to change about the framing, most important first; empty when it is fine. */
export function framingIssues(
  points: readonly number[],
  aspect: number,
  rules: FramingRules = FRAMING_RULES,
): FramingCode[] {
  const fill = area(points, aspect) / aspect; // the picture is aspect × 1
  const touching = points.some((v) => v < rules.edgeMargin || v > 1 - rules.edgeMargin);
  const out: FramingCode[] = [];
  if (fill > rules.maxFill || touching) out.push('FARTHER');
  else if (fill < rules.minFill) out.push('CLOSER');
  const top = side(points, aspect, 0);
  const right = side(points, aspect, 1);
  const bottom = side(points, aspect, 2);
  const left = side(points, aspect, 3);
  const ratio = Math.max(top / bottom, bottom / top, left / right, right / left);
  if (Number.isFinite(ratio) && ratio > rules.maxSideRatio) out.push('FACE_ON');
  return out;
}

/** The automatic shot waits for the corners to hold this long (§3.5). */
export const STEADY_MS = 600;
/**
 * Each corner may wander this far (share of the picture) and still count as still: a hand
 * trembles, and the analysis grid moves a corner by a cell (about 1 %) between looks.
 */
const STEADY_TOLERANCE = 0.03;
/** A look without a quad, or two, does not end a still spell nor hide the outline. */
const MAX_MISSES = 2;
/** A new quad this close to the last one is the same quad, averaged in this much. */
const SAME_QUAD = 0.06;
const SMOOTHING = 0.5;

export interface Steadiness {
  /** The quad the current still spell started with. */
  anchor: number[];
  since: number;
  /** Looks in a row without a quad. */
  misses: number;
}

/** The still spell after this look: kept while every corner stays near its start. */
export function trackSteadiness(
  previous: Steadiness | null,
  points: readonly number[] | null,
  now: number,
): Steadiness | null {
  if (!points) {
    return previous && previous.misses < MAX_MISSES
      ? { ...previous, misses: previous.misses + 1 }
      : null;
  }
  if (
    previous &&
    points.every((v, i) => Math.abs(v - (previous.anchor[i] ?? 0)) <= STEADY_TOLERANCE)
  ) {
    return previous.misses === 0 ? previous : { ...previous, misses: 0 };
  }
  return { anchor: [...points], since: now, misses: 0 };
}

/** 0..1 of the way to a still enough quad for the automatic shot. */
export function steadyProgress(steadiness: Steadiness | null, now: number): number {
  if (!steadiness) return 0;
  return Math.min(1, (now - steadiness.since) / STEADY_MS);
}

export interface Smoothed {
  points: number[];
  misses: number;
}

/**
 * The quad to show and use: a new one close to the last is averaged with it (the grid's
 * jitter goes), a far one replaces it, and a look or two without one keeps the last.
 */
export function smoothQuad(
  previous: Smoothed | null,
  points: readonly number[] | null,
): Smoothed | null {
  if (!points) {
    return previous && previous.misses < MAX_MISSES
      ? { points: previous.points, misses: previous.misses + 1 }
      : null;
  }
  if (previous && points.every((v, i) => Math.abs(v - (previous.points[i] ?? 0)) <= SAME_QUAD)) {
    return {
      points: points.map(
        (v, i) => (previous.points[i] ?? 0) + SMOOTHING * (v - (previous.points[i] ?? 0)),
      ),
      misses: 0,
    };
  }
  return { points: [...points], misses: 0 };
}

/** Framing problems that hold the automatic shot back; the others are advice only. */
export function blocksAutoShot(code: FramingCode): boolean {
  // A work touching the picture's edge may be cut off. Closer, face on: the shot still
  // works, the server corrects the perspective.
  return code === 'FARTHER';
}
