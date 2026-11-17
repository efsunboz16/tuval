import { describe, expect, it } from 'vitest';

import { comparePositions, isPosition, positionBetween, positionsBetween } from './position';

describe('positions (fractional indexing)', () => {
  it('appends, prepends and inserts between neighbours', () => {
    const first = positionBetween(null, null);
    const last = positionBetween(first, null);
    const before = positionBetween(null, first);
    const middle = positionBetween(first, last);
    const sorted = [last, middle, before, first].sort(comparePositions);
    expect(sorted).toEqual([before, first, middle, last]);
  });

  it('keeps byte order where a language collation would not', () => {
    // Uppercase sorts before lowercase in byte order; en_US would put "a" first.
    const keys = positionsBetween(null, null, 80);
    expect([...keys].sort(comparePositions)).toEqual(keys);
    expect(keys.some((key) => /[A-Z]/.test(key.slice(1)))).toBe(true);
  });

  it('accepts only keys the scheme can produce', () => {
    for (const key of positionsBetween(null, null, 20)) expect(isPosition(key), key).toBe(true);
    for (const key of ['', 'a', '0a', 'a0 ', 'a-1', 'a10', 'ä0', 'a'.padEnd(80, '1')]) {
      expect(isPosition(key), key).toBe(false);
    }
  });
});
