/**
 * The home page wall (ARCHITECTURE.md §8.7): pure selection rules, no database.
 * - up to 8 works chosen by an editor in the last 30 days, newest choice first;
 * - then up to 16 of the newest public works;
 * - at most 2 works per artist across both;
 * - shuffled with the day as the seed: the same all day, different the next.
 */

export const WALL_FEATURED_MAX = 8;
export const WALL_RECENT_MAX = 16;
export const WALL_PER_ARTIST_MAX = 2;
export const WALL_FEATURED_DAYS = 30;

/** The wall's day turns at midnight in Istanbul, where the platform lives. */
const TIME_ZONE = 'Europe/Istanbul';

export interface WallCandidate {
  id: string;
  ownerId: string;
}

/** `YYYY-MM-DD` of `now` in Istanbul. */
export function wallDay(now: Date): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** FNV-1a: a string to a 32-bit seed. */
function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32: small, fast, good enough to shuffle a wall. Not for anything secret. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Fisher–Yates with a seeded generator: the same seed gives the same order. */
export function seededShuffle<Item>(items: readonly Item[], seed: string): Item[] {
  const random = seededRandom(hashString(seed));
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    const held = result[index] as Item;
    result[index] = result[other] as Item;
    result[other] = held;
  }
  return result;
}

/**
 * Picks the wall. `featured` comes newest choice first, `recent` newest first; both are
 * candidates already visible to everyone. A work in both lists is taken once.
 */
export function selectWall<Item extends WallCandidate>(
  featured: readonly Item[],
  recent: readonly Item[],
  options: { seed: string },
): Item[] {
  const chosen: Item[] = [];
  const taken = new Set<string>();
  const perArtist = new Map<string, number>();

  const take = (pool: readonly Item[], max: number) => {
    let count = 0;
    for (const item of pool) {
      if (count >= max) break;
      if (taken.has(item.id)) continue;
      const works = perArtist.get(item.ownerId) ?? 0;
      if (works >= WALL_PER_ARTIST_MAX) continue;
      chosen.push(item);
      taken.add(item.id);
      perArtist.set(item.ownerId, works + 1);
      count += 1;
    }
  };

  take(featured, WALL_FEATURED_MAX);
  take(recent, WALL_RECENT_MAX);
  return seededShuffle(chosen, options.seed);
}
