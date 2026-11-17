/** Spacing scale in px, multiples of 4 (DESIGN.md §5.1). */
export const SPACING = [4, 8, 12, 16, 24, 32, 48, 64, 96, 128] as const;

/** Corner radii in px (DESIGN.md §5.1). Artworks, passe-partout and covers are never rounded. */
export const RADIUS = {
  control: 6,
  dialog: 12,
  art: 0,
} as const;

/** Page layout (DESIGN.md §5.1). */
export const LAYOUT = {
  columns: 12,
  maxWidth: 1440,
  pageMargin: 'clamp(16px, 4vw, 64px)',
  gutter: 24,
  gutterMobile: 16,
  /** Minimum touch target in pt (DESIGN.md §5.4). */
  touchTarget: 44,
} as const;
