/**
 * The live event whose screen is open now (ROADMAP 11.4): its vote push needs no banner,
 * the vote is already on screen. Set while the screen is focused.
 */
let active: string | null = null;

export function setActiveLiveEvent(id: string | null) {
  active = id;
}

export function isActiveLiveEvent(id: unknown): boolean {
  return typeof id === 'string' && id === active;
}
