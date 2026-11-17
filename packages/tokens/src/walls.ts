import { PALETTE, type Hex } from './colors';
import { mutedTextOn } from './contrast';

/** Text colours used on walls (DESIGN.md §2.1). */
export const WALL_TEXT_COLORS = {
  payne: PALETTE.payne,
  titanyum: PALETTE.titanyum,
} as const;

export type WallTextColorName = keyof typeof WALL_TEXT_COLORS;

/**
 * Wall colours a portfolio owner can pick (DESIGN.md §2.3). Keys match `WALLS` in
 * @tuval/shared. `label` is the text colour that stays readable on the wall;
 * contrast.test.ts checks it is the higher-contrast choice.
 */
export const WALL_COLORS = {
  gesso: { hex: '#E8E8E3', label: 'payne' },
  adacayi: { hex: '#AEB8A6', label: 'payne' },
  okr: { hex: '#C9A867', label: 'payne' },
  kursun: { hex: '#4B5058', label: 'titanyum' },
  viridyan: { hex: '#1F4A41', label: 'titanyum' },
  prusya: { hex: '#16324A', label: 'titanyum' },
  venedik: { hex: '#5B2127', label: 'titanyum' },
} as const satisfies Record<string, { hex: Hex; label: WallTextColorName }>;

export type WallColorName = keyof typeof WALL_COLORS;

export interface WallTheme {
  /** Wall background. */
  background: Hex;
  /** Primary text: artist name, artwork title. */
  text: Hex;
  /** Secondary text: technique, dimensions. Derived so it passes AA on this wall. */
  muted: Hex;
}

function wallTheme(name: WallColorName): WallTheme {
  const { hex, label } = WALL_COLORS[name];
  const text = WALL_TEXT_COLORS[label];
  return { background: hex, text, muted: mutedTextOn(hex, text) };
}

function buildWallThemes(): Record<WallColorName, WallTheme> {
  return {
    gesso: wallTheme('gesso'),
    adacayi: wallTheme('adacayi'),
    okr: wallTheme('okr'),
    kursun: wallTheme('kursun'),
    viridyan: wallTheme('viridyan'),
    prusya: wallTheme('prusya'),
    venedik: wallTheme('venedik'),
  };
}

/** Full colour set per wall, ready for CSS variables or a mobile theme. */
export const WALL_THEMES = buildWallThemes();
