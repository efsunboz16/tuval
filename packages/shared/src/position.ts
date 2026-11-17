import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Order keys for hand-sorted lists (portfolio artworks): a new place is a key between
 * its neighbours, so moving one item rewrites one row (CLAUDE.md, fractional indexing).
 *
 * Keys compare by byte ("a0" < "a1" < "a1V" < "b00"), so the database column must use
 * COLLATE "C"; a language collation would sort "B0" next to "b0".
 */

/** Long enough for years of reordering, short enough to keep indexes small. */
export const POSITION_MAX_LENGTH = 64;

/** A key that sorts between `before` and `after`; null means the start or the end. */
export function positionBetween(before: string | null, after: string | null): string {
  return generateKeyBetween(before, after);
}

/** `count` evenly spread keys between `before` and `after`. */
export function positionsBetween(
  before: string | null,
  after: string | null,
  count: number,
): string[] {
  return generateNKeysBetween(before, after, count);
}

/** Whether a client-sent key is one this scheme could have produced. */
export function isPosition(value: string): boolean {
  if (value.length === 0 || value.length > POSITION_MAX_LENGTH) return false;
  if (!/^[A-Za-z][0-9A-Za-z]*$/.test(value)) return false;
  try {
    // Throws for malformed keys (wrong integer length, trailing zero, ...).
    generateKeyBetween(value, null);
    return true;
  } catch {
    return false;
  }
}

/** Byte-order comparison, the order the database (COLLATE "C") keeps. */
export function comparePositions(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
