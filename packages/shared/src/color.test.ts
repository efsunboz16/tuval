import { describe, expect, it } from 'vitest';

import { hexToOklch, isHexColor, oklchToHex, rgbToHex, wallTintOf } from './color';

describe('OKLCH conversions', () => {
  it('matches reference values', () => {
    // Reference: https://oklch.com
    const white = hexToOklch('#ffffff');
    expect(white.l).toBeCloseTo(1, 4);
    expect(white.c).toBeCloseTo(0, 4);

    const red = hexToOklch('#ff0000');
    expect(red.l).toBeCloseTo(0.628, 3);
    expect(red.c).toBeCloseTo(0.2577, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
  });

  it('round-trips sRGB colours', () => {
    for (const hex of ['#000000', '#ffffff', '#16324a', '#c8102e', '#fafaf7', '#3d7a5a']) {
      expect(oklchToHex(hexToOklch(hex))).toBe(hex);
    }
  });

  it('writes and checks #rrggbb', () => {
    expect(rgbToHex(255, 128, 0)).toBe('#ff8000');
    expect(rgbToHex(300, -4, 15.6)).toBe('#ff0010');
    expect(isHexColor('#A1b2C3')).toBe(true);
    expect(isHexColor('a1b2c3')).toBe(false);
    expect(() => hexToOklch('red')).toThrow();
  });
});

describe('wallTintOf (DESIGN.md §2.4)', () => {
  it('fixes the lightness and keeps chroma at most 0.03, on the same hue', () => {
    for (const [hex, theme, lightness] of [
      ['#c8102e', 'light', 0.92],
      ['#16324a', 'light', 0.92],
      ['#c8102e', 'dark', 0.22],
    ] as const) {
      const source = hexToOklch(hex);
      const tint = hexToOklch(wallTintOf(hex, theme));
      // Rounding to 8-bit channels moves the values a little.
      expect(tint.l).toBeCloseTo(lightness, 2);
      expect(tint.c).toBeLessThanOrEqual(0.032);
      expect(Math.abs(tint.h - source.h)).toBeLessThan(8);
    }
  });

  it('stays neutral for a grey work', () => {
    const tint = hexToOklch(wallTintOf('#808080'));
    expect(tint.c).toBeLessThan(0.002);
  });
});
