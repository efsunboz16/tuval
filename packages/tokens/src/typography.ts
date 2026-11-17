/**
 * Type system (DESIGN.md §3). Families fall back to the system stack until the
 * web fonts are wired up with next/font (ROADMAP 3.2), which sets the
 * `--font-schibsted`, `--font-newsreader` and `--font-plex-mono` variables.
 */
export const FONT_FAMILIES = {
  sans: {
    web: 'var(--font-schibsted, ui-sans-serif), ui-sans-serif, system-ui, sans-serif',
    mobile: 'SchibstedGrotesk',
  },
  serif: {
    web: 'var(--font-newsreader, ui-serif), ui-serif, Georgia, serif',
    mobile: 'Newsreader',
  },
  mono: {
    web: 'var(--font-plex-mono, ui-monospace), ui-monospace, Menlo, Consolas, monospace',
    mobile: 'IBMPlexMono',
  },
} as const;

export type FontFamilyName = keyof typeof FONT_FAMILIES;

/** Classic type scale in px (DESIGN.md §3.2). */
export const TYPE_SCALE = [12, 14, 16, 18, 21, 24, 36, 48, 60, 72] as const;

export interface TypeRole {
  family: FontFamilyName;
  /** Size in px at the largest breakpoint; mobile apps use this directly. */
  size: number;
  /** Fluid size for the web, when the role scales with the viewport. */
  fluid?: string;
  lineHeight: number;
  weight: number;
  /** Letter spacing in em. */
  letterSpacing?: number;
  italic?: boolean;
  /** Variable font optical size axis. */
  opticalSize?: number;
  tabularNums?: boolean;
}

/** Typographic roles (DESIGN.md §3.2). Keys become Tailwind `text-*` utilities. */
export const TYPE_ROLES = {
  /** Page masthead on platform pages only, once per page. */
  poster: {
    family: 'sans',
    size: 176,
    fluid: 'clamp(72px, 12vw, 176px)',
    lineHeight: 0.92,
    weight: 800,
    letterSpacing: -0.03,
  },
  /** Artist name on the portfolio. */
  display: {
    family: 'sans',
    size: 72,
    fluid: 'clamp(44px, 5vw + 24px, 72px)',
    lineHeight: 1.02,
    weight: 800,
    letterSpacing: -0.02,
  },
  h1: {
    family: 'sans',
    size: 48,
    fluid: 'clamp(36px, 2.5vw + 24px, 48px)',
    lineHeight: 1.08,
    weight: 700,
    letterSpacing: -0.015,
  },
  h2: { family: 'sans', size: 36, lineHeight: 1.12, weight: 700 },
  h3: { family: 'sans', size: 24, lineHeight: 1.25, weight: 600 },
  /**
   * Title in a card or list row: magazine and competition rows (21/600), the
   * inventory card's name (18/600). Added in 3.5.
   */
  title: {
    family: 'sans',
    size: 21,
    fluid: 'clamp(18px, 0.3vw + 17px, 21px)',
    lineHeight: 1.25,
    weight: 600,
  },
  /** Magazine headline. */
  headline: {
    family: 'serif',
    size: 60,
    fluid: 'clamp(36px, 3vw + 24px, 60px)',
    lineHeight: 1.08,
    weight: 500,
    opticalSize: 72,
  },
  /** Interface body text. */
  body: { family: 'sans', size: 16, lineHeight: 1.5, weight: 400 },
  /** Controls: button text, form labels, menu items, tabs. */
  label: { family: 'sans', size: 14, lineHeight: 1.3, weight: 500 },
  /**
   * Long-form reading text; keep lines at 60–72 characters. The optical size
   * follows the font size (`font-optical-sizing: auto`), which lands in 16–24.
   */
  prose: {
    family: 'serif',
    size: 21,
    fluid: 'clamp(18px, 0.3vw + 17px, 21px)',
    lineHeight: 1.65,
    weight: 400,
  },
  /** Artwork title in a wall label: always italic. */
  'artwork-title': {
    family: 'serif',
    size: 21,
    fluid: 'clamp(18px, 0.3vw + 17px, 21px)',
    lineHeight: 1.3,
    weight: 500,
    italic: true,
  },
  /** Wall label info line: technique, dimensions. */
  'label-info': { family: 'sans', size: 14, lineHeight: 1.45, weight: 400 },
  /** Competition deadline and event date (`06.09`). */
  date: {
    family: 'sans',
    size: 48,
    fluid: 'clamp(36px, 1.2vw + 31px, 48px)',
    lineHeight: 1,
    weight: 500,
    tabularNums: true,
  },
  small: { family: 'sans', size: 12, lineHeight: 1.4, weight: 500 },
  /** Dates, dimensions, inventory-card field names. Sentence case, never uppercased. */
  meta: { family: 'mono', size: 12, lineHeight: 1.4, weight: 400 },
} as const satisfies Record<string, TypeRole>;

export type TypeRoleName = keyof typeof TYPE_ROLES;
