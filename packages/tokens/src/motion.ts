/** Durations in ms (DESIGN.md §7.1). */
export const DURATION = {
  /** Button press, toggle. */
  quick: 140,
  /** Image fade-in, menus. */
  base: 220,
  /** Page and wall-colour transitions, the cetvel line draw. */
  slow: 420,
} as const;

/** Cubic-bezier control points (DESIGN.md §7.1). */
export const EASING = {
  standard: [0.2, 0, 0, 1],
  exit: [0.4, 0, 1, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

/** Spring used when an artwork settles on the wall (Motion, Reanimated). */
export const SPRING = {
  hang: { stiffness: 140, damping: 18 },
} as const;

export function cubicBezier(name: keyof typeof EASING): string {
  return `cubic-bezier(${EASING[name].join(', ')})`;
}
