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

export type Spring = { stiffness: number; damping: number; mass?: number };

/** How close to rest (as a fraction of the distance) counts as settled. */
const SETTLED = 0.001;

/**
 * Progress (0 → 1) of a spring released from rest at time `t` seconds: the closed-form
 * damped harmonic oscillator, so the curve matches what Motion or Reanimated would draw.
 */
export function springProgress({ stiffness, damping, mass = 1 }: Spring, t: number): number {
  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega * t);
    return 1 - decay * (Math.cos(omegaD * t) + ((zeta * omega) / omegaD) * Math.sin(omegaD * t));
  }
  if (zeta === 1) return 1 - Math.exp(-omega * t) * (1 + omega * t);
  const root = Math.sqrt(zeta * zeta - 1);
  const fast = -omega * (zeta - root);
  const slow = -omega * (zeta + root);
  return 1 - (slow * Math.exp(fast * t) - fast * Math.exp(slow * t)) / (slow - fast);
}

/** Seconds until the spring stays within SETTLED of rest (its envelope, for an underdamped one). */
export function springDuration(spring: Spring): number {
  const { stiffness, damping, mass = 1 } = spring;
  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    const amplitude = Math.hypot(1, (zeta * omega) / omegaD);
    return Math.log(amplitude / SETTLED) / (zeta * omega);
  }
  // Critical or overdamped: no closed form worth having; walk forward in 10 ms steps.
  let t = 0;
  while (1 - springProgress(spring, t) > SETTLED) t += 0.01;
  return t;
}

/**
 * A spring as a CSS easing (`linear()` with evenly spaced points) and the duration it
 * needs, so CSS animations settle like the Motion/Reanimated spring of the same name.
 */
export function springEasing(spring: Spring, points = 40): { easing: string; durationMs: number } {
  const duration = springDuration(spring);
  const stops = Array.from({ length: points + 1 }, (_, i) => {
    const value = i === points ? 1 : springProgress(spring, (duration * i) / points);
    return String(Math.round(value * 1000) / 1000);
  });
  return { easing: `linear(${stops.join(', ')})`, durationMs: Math.round(duration * 1000) };
}
