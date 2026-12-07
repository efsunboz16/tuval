/**
 * The burst for glare (DIGITIZATION.md §3.6, ROADMAP 9.6b): when the live checks see glare
 * at the shot, two more frames are taken with the phone moved a little to the right, then
 * to the left. A reflection moves with the phone and the work does not, so the server
 * fills the first frame's glare from the others (S5). Points are the upright picture's,
 * normalized (frame-space.ts).
 */

import type { LiveIssueCode } from './frame-quality';

export type BurstStep = 'right' | 'left';

/** After the first frame: one to the right of it, one to the left of it. */
export const BURST_STEPS: readonly BurstStep[] = ['right', 'left'];
export const BURST_FRAMES = 1 + BURST_STEPS.length;

/**
 * How far the work's centre must move across the picture (share of its width) before
 * the next frame: on the burst evaluation set the phone moves 8-15 % of the work's
 * width, the work fills most of the picture, so 5 % of the picture is a small move
 * that still shifts a reflection clear of where it was.
 */
export const BURST_SHIFT = 0.05;

export interface Burst {
  /** The work's centre in the first frame (share of the picture's width). */
  anchorX: number;
  /** Index into BURST_STEPS of the frame being waited for. */
  step: number;
}

/** Whether to take a burst: the shot was taken with glare in sight. */
export function wantsBurst(issues: readonly LiveIssueCode[]): boolean {
  return issues.includes('GLARE');
}

export function centreX(points: readonly number[]): number {
  return ((points[0] ?? 0) + (points[2] ?? 0) + (points[4] ?? 0) + (points[6] ?? 0)) / 4;
}

export function startBurst(points: readonly number[]): Burst {
  return { anchorX: centreX(points), step: 0 };
}

/**
 * 0..1 of the way to the next frame's position. Moving the phone right moves the work
 * left in the picture, and the other way round.
 */
export function burstProgress(burst: Burst, points: readonly number[] | null): number {
  if (!points) return 0;
  const step = BURST_STEPS[burst.step];
  const moved = centreX(points) - burst.anchorX;
  const toward = step === 'right' ? -moved : moved;
  return Math.max(0, Math.min(1, toward / BURST_SHIFT));
}

/** The burst after a frame was taken, or null when it is complete. */
export function nextBurst(burst: Burst): Burst | null {
  const step = burst.step + 1;
  return step < BURST_STEPS.length ? { ...burst, step } : null;
}

/** Live problems that hold a burst frame back: glare is the reason for the burst. */
export function blocksBurstFrame(code: LiveIssueCode): boolean {
  return code !== 'GLARE';
}
