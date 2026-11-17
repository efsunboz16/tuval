/** Text colours used on walls (DESIGN.md §2.1). */
export const WALL_TEXT_COLORS = {
  payne: '#28303B',
  titanyum: '#FAFAF7',
} as const;

/**
 * Wall colours a portfolio owner can pick (DESIGN.md §2.3). Keys match `WALLS` in
 * @tuval/shared. `label` is the text colour that stays readable on the wall.
 * ROADMAP 3.1 adds the rest of the palette and the contrast test.
 */
export const WALL_COLORS = {
  gesso: { hex: '#E8E8E3', label: 'payne' },
  adacayi: { hex: '#AEB8A6', label: 'payne' },
  okr: { hex: '#C9A867', label: 'payne' },
  kursun: { hex: '#4B5058', label: 'titanyum' },
  viridyan: { hex: '#1F4A41', label: 'titanyum' },
  prusya: { hex: '#16324A', label: 'titanyum' },
  venedik: { hex: '#5B2127', label: 'titanyum' },
} as const satisfies Record<string, { hex: `#${string}`; label: keyof typeof WALL_TEXT_COLORS }>;

export type WallColorName = keyof typeof WALL_COLORS;
