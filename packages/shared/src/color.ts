/**
 * Colour helpers for what the image pipeline derives from an artwork (DESIGN.md §2.4).
 * OKLCH conversions follow Björn Ottosson's OKLab definition, on sRGB with the standard
 * transfer curve. Hex strings are `#rrggbb`, lowercase on output.
 */

export interface Oklch {
  /** Lightness, 0–1. */
  l: number;
  /** Chroma, 0 to about 0.37 inside sRGB. */
  c: number;
  /** Hue in degrees, 0–360. Meaningless when chroma is 0. */
  h: number;
}

type Rgb = [number, number, number];

const HEX = /^#([0-9a-f]{6})$/i;

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

function parse(hex: string): Rgb {
  const match = HEX.exec(hex);
  if (!match) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = Number.parseInt(match[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const byte = (channel: number) =>
  Math.round(Math.min(1, Math.max(0, channel)) * 255)
    .toString(16)
    .padStart(2, '0');

/** sRGB channels, 0–255 each, as `#rrggbb`. Out-of-range values are clamped. */
export function rgbToHex(r: number, g: number, b: number): string {
  return `#${byte(r / 255)}${byte(g / 255)}${byte(b / 255)}`;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = parse(hex).map((v) => toLinear(v / 255)) as Rgb;

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const hue = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: hue < 0 ? hue + 360 : hue };
}

/** Back to `#rrggbb`. Colours outside sRGB are clamped per channel. */
export function oklchToHex({ l: L, c, h }: Oklch): string {
  const rad = (h * Math.PI) / 180;
  const A = c * Math.cos(rad);
  const B = c * Math.sin(rad);

  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;

  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return `#${byte(toGamma(r))}${byte(toGamma(g))}${byte(toGamma(b))}`;
}

/** DESIGN.md §2.4: the tint keeps the work's hue, at a fixed lightness and almost no chroma. */
export const WALL_TINT = {
  light: { lightness: 0.92, maxChroma: 0.03 },
  dark: { lightness: 0.22, maxChroma: 0.03 },
} as const;

/**
 * The detail page background derived from an artwork's dominant colour: its "air",
 * quiet enough never to compete with the work.
 */
export function wallTintOf(dominantColor: string, theme: keyof typeof WALL_TINT = 'light'): string {
  const { lightness, maxChroma } = WALL_TINT[theme];
  const { c, h } = hexToOklch(dominantColor);
  return oklchToHex({ l: lightness, c: Math.min(c, maxChroma), h });
}
