/**
 * The flatness indicator (DIGITIZATION.md §3.2): is the phone parallel to the work? A work
 * on a wall wants the phone upright, one on a table wants it flat; which of the two is
 * guessed from how the phone is held.
 *
 * Gravity alone gives the tilt towards or away from the work. Turning left or right in
 * front of a wall does not change gravity, so that part is left to corner detection
 * (ROADMAP 9.6). Only magnitudes are used: the sign of each axis differs between platforms.
 */

export interface Gravity {
  x: number;
  y: number;
  z: number;
}

export type LevelMode = 'wall' | 'table';

export interface Level {
  mode: LevelMode;
  /** Degrees away from parallel to the work. */
  degrees: number;
  ok: boolean;
}

/** Above this the photo starts to keystone noticeably (§3.2). */
export const LEVEL_TOLERANCE_DEGREES = 5;

/** Smoothing for the accelerometer: the share of each new reading. */
const SMOOTHING = 0.35;

const DEG = 180 / Math.PI;

/** Exponential smoothing of the readings, so a steady hand reads steady. */
export function smoothGravity(previous: Gravity | null, next: Gravity): Gravity {
  if (!previous) return next;
  return {
    x: previous.x + SMOOTHING * (next.x - previous.x),
    y: previous.y + SMOOTHING * (next.y - previous.y),
    z: previous.z + SMOOTHING * (next.z - previous.z),
  };
}

/**
 * The tilt from the nearer of the two poses; null while the phone is moving too much for
 * the reading to be gravity (in free fall, or shaken).
 */
export function levelOf(g: Gravity): Level | null {
  const norm = Math.hypot(g.x, g.y, g.z);
  if (norm < 0.5 || norm > 1.5) return null;
  // The share of gravity along the camera's axis: 0 upright, 1 flat.
  const along = Math.min(1, Math.abs(g.z) / norm);
  const fromUpright = Math.asin(along) * DEG;
  const fromFlat = Math.acos(along) * DEG;
  const mode: LevelMode = fromFlat < fromUpright ? 'table' : 'wall';
  const degrees = Math.round(mode === 'table' ? fromFlat : fromUpright);
  return { mode, degrees, ok: degrees <= LEVEL_TOLERANCE_DEGREES };
}
