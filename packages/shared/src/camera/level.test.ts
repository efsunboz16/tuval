import { describe, expect, it } from 'vitest';

import { levelOf, smoothGravity } from './level';

const RAD = Math.PI / 180;

/** Gravity in g for a phone pitched `deg` away from upright (towards lying flat). */
const pitched = (deg: number, sign = 1) => ({
  x: 0,
  y: sign * Math.cos(deg * RAD),
  z: sign * Math.sin(deg * RAD),
});

describe('levelOf', () => {
  it('reads an upright phone as parallel to a wall', () => {
    expect(levelOf(pitched(0))).toEqual({ mode: 'wall', degrees: 0, ok: true });
  });

  it('reads a flat phone as parallel to a table', () => {
    expect(levelOf(pitched(90))).toEqual({ mode: 'table', degrees: 0, ok: true });
  });

  it('warns past five degrees', () => {
    expect(levelOf(pitched(5))?.ok).toBe(true);
    expect(levelOf(pitched(8))).toEqual({ mode: 'wall', degrees: 8, ok: false });
    expect(levelOf(pitched(80))).toEqual({ mode: 'table', degrees: 10, ok: false });
  });

  it('does not depend on the axes’ signs, which differ by platform', () => {
    expect(levelOf(pitched(12, -1))).toEqual(levelOf(pitched(12)));
  });

  it('ignores turning the phone around the camera’s axis', () => {
    // Landscape instead of portrait: gravity along x instead of y.
    expect(levelOf({ x: Math.cos(3 * RAD), y: 0, z: Math.sin(3 * RAD) })?.degrees).toBe(3);
  });

  it('has no reading while the phone is shaken', () => {
    expect(levelOf({ x: 0, y: 0.2, z: 0.1 })).toBeNull();
    expect(levelOf({ x: 1.5, y: 1, z: 0 })).toBeNull();
  });
});

describe('smoothGravity', () => {
  it('starts from the first reading and moves part of the way after', () => {
    const first = { x: 0, y: 1, z: 0 };
    expect(smoothGravity(null, first)).toEqual(first);
    expect(smoothGravity(first, { x: 0, y: 0, z: 1 })).toEqual({ x: 0, y: 0.65, z: 0.35 });
  });
});
