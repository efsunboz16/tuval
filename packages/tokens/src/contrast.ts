import type { Hex } from './colors';

/** WCAG 2.x minimum contrast for normal-size text (AA). */
export const AA_TEXT = 4.5;
/** WCAG 2.x minimum contrast for UI components and focus indicators (1.4.11). */
export const AA_NON_TEXT = 3;

/**
 * Derived colours aim slightly above AA so that rounding to 8-bit channels or a
 * browser's colour handling never pushes them under the line.
 */
const DERIVED_TARGET = 4.6;

type Rgb = readonly [number, number, number];

export function parseHex(hex: Hex): Rgb {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) throw new Error(`Expected a 6-digit hex colour, got "${hex}"`);
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(rgb: Rgb): Hex {
  const parts = rgb.map((c) =>
    Math.round(Math.min(255, Math.max(0, c)))
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${parts.join('').toUpperCase()}`;
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance as defined by WCAG 2.x. */
export function luminance(hex: Hex): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two opaque colours (1–21). */
export function contrastRatio(a: Hex, b: Hex): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [light, dark] = la > lb ? [la, lb] : [lb, la];
  return (light + 0.05) / (dark + 0.05);
}

/** `fg` laid over `bg` at the given opacity (0–1), as an opaque colour. */
export function mix(fg: Hex, bg: Hex, opacity: number): Hex {
  const f = parseHex(fg);
  const b = parseHex(bg);
  const blend = (i: 0 | 1 | 2) => f[i] * opacity + b[i] * (1 - opacity);
  return toHex([blend(0), blend(1), blend(2)]);
}

/** The candidate with the highest contrast against `bg`. */
export function pickTextColor<T extends Hex>(bg: Hex, candidates: readonly T[]): T {
  const [first, ...rest] = candidates;
  if (first === undefined) throw new Error('pickTextColor needs at least one candidate');
  return rest.reduce(
    (best, c) => (contrastRatio(c, bg) > contrastRatio(best, bg) ? c : best),
    first,
  );
}

/** `color` faded towards `bg` as far as it can go while keeping `target` contrast. */
export function fadeTowards(color: Hex, bg: Hex, target: number): Hex {
  if (contrastRatio(color, bg) < target) {
    throw new Error(`${color} is under ${target}:1 on ${bg}; there is nothing to fade`);
  }
  let faded = color;
  for (let step = 99; step >= 0; step -= 1) {
    const candidate = mix(color, bg, step / 100);
    if (contrastRatio(candidate, bg) < target) break;
    faded = candidate;
  }
  return faded;
}

/** `color` moved towards `toward` just far enough to reach `target` contrast on `bg`. */
export function liftTowards(color: Hex, toward: Hex, bg: Hex, target: number): Hex {
  for (let step = 0; step <= 100; step += 1) {
    const candidate = mix(toward, color, step / 100);
    if (contrastRatio(candidate, bg) >= target) return candidate;
  }
  throw new Error(`${toward} itself is under ${target}:1 on ${bg}`);
}

/**
 * Secondary text for a surface: `text` faded towards `bg` as far as AA allows.
 * Used for wall labels, where a fixed grey fails on mid-tone and dark walls
 * (DESIGN.md §2.3).
 */
export function mutedTextOn(bg: Hex, text: Hex): Hex {
  return fadeTowards(text, bg, DERIVED_TARGET);
}

/** Status colour adjusted so it stays readable as text on a dark surface. */
export function textOnDark(color: Hex, light: Hex, bg: Hex): Hex {
  return liftTowards(color, light, bg, DERIVED_TARGET);
}

/** Lightest boundary colour that still meets 3:1 for UI components (WCAG 1.4.11). */
export function boundaryOn(bg: Hex, color: Hex): Hex {
  return fadeTowards(color, bg, AA_NON_TEXT + 0.1);
}
