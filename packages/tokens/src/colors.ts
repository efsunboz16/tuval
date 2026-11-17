import { boundaryOn, textOnDark } from './contrast';

export type Hex = `#${string}`;

/** Base palette, named after paint pigments (DESIGN.md §2.1). */
export const PALETTE = {
  /** Default wall; surfaces where artworks hang. */
  gesso: '#E8E8E3',
  /** Paper surface (DESIGN.md §1), passe-partout, cards, inputs, text on dark. */
  titanyum: '#FAFAF7',
  /** Body text, primary button, icons. Used instead of black. */
  payne: '#28303B',
  /** Secondary text. */
  grafit: '#5C6067',
  /** Home page wall, dark sections. */
  prusya: '#16324A',
  /** The single accent: focus ring, active tab, "Seçki", near deadlines. Never text on light. */
  kadmiyum: '#E9B02B',
} as const satisfies Record<string, Hex>;

/** Status colours; all pass AA as text on gesso and titanyum. */
export const STATUS = {
  /** Success. */
  krom: '#2F6B4F',
  /** Error, delete. */
  alizarin: '#B3263A',
  /** Warning text. Darkened from #9A6B12 in ROADMAP 3.1 to pass AA on gesso. */
  okr: '#835B0F',
} as const satisfies Record<string, Hex>;

/** "Gece galerisi" dark theme (DESIGN.md §2.2). */
export const DARK = {
  background: '#0F2233',
  surface: '#16324A',
  text: PALETTE.titanyum,
  textSecondary: '#A9B4C0',
  passepartout: '#1C3B55',
} as const satisfies Record<string, Hex>;

/**
 * Status colours for the dark theme: each one lightened towards titanyum just
 * enough to pass AA on the lightest dark surface (the passe-partout).
 */
export const DARK_STATUS = {
  krom: textOnDark(STATUS.krom, PALETTE.titanyum, DARK.passepartout),
  alizarin: textOnDark(STATUS.alizarin, PALETTE.titanyum, DARK.passepartout),
  okr: textOnDark(STATUS.okr, PALETTE.titanyum, DARK.passepartout),
} as const satisfies Record<keyof typeof STATUS, Hex>;

/**
 * Lines (DESIGN.md §2.1). `border` is the quiet 12% edge for cards and dividers;
 * `input` is the field boundary, which must reach 3:1 (WCAG 1.4.11) on the
 * darker light surface; `cetvel` is the full-strength structural rule.
 */
export const LINES = {
  light: {
    border: 'rgb(40 48 59 / 0.12)',
    input: boundaryOn(PALETTE.gesso, PALETTE.payne),
    cetvel: PALETTE.payne,
  },
  dark: {
    border: 'rgb(250 250 247 / 0.14)',
    input: boundaryOn(DARK.passepartout, PALETTE.titanyum),
    cetvel: 'rgb(250 250 247 / 0.8)',
  },
} as const;

/**
 * Focus indicator: an inner kadmiyum ring with an outer halo in the surface's
 * text colour. Kadmiyum alone is under 3:1 on light surfaces, the halo carries
 * the contrast there (DESIGN.md §9).
 */
export const FOCUS = {
  ring: PALETTE.kadmiyum,
  haloLight: PALETTE.payne,
  haloDark: PALETTE.titanyum,
  width: 2,
  offset: 2,
} as const;
