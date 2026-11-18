import { describe, expect, it } from 'vitest';

import {
  seededShuffle,
  selectWall,
  wallDay,
  WALL_FEATURED_MAX,
  WALL_RECENT_MAX,
  type WallCandidate,
} from './selection';

/** `count` works, `perArtist` of them by each artist, ids prefixed so pools stay apart. */
function works(prefix: string, count: number, perArtist = 1): WallCandidate[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`,
    ownerId: `${prefix}-artist-${Math.floor(index / perArtist)}`,
  }));
}

const ids = (items: WallCandidate[]) => items.map((item) => item.id).sort();
const SEED = '2026-11-18';

describe('selectWall', () => {
  it('takes 8 featured works and 16 recent ones', () => {
    const wall = selectWall(works('f', 20), works('r', 40), { seed: SEED });
    expect(wall).toHaveLength(WALL_FEATURED_MAX + WALL_RECENT_MAX);
    expect(wall.filter((item) => item.id.startsWith('f'))).toHaveLength(8);
    // The newest of each pool, not any 8 or 16.
    expect(ids(wall.filter((item) => item.id.startsWith('f')))).toEqual(ids(works('f', 8)));
    expect(ids(wall.filter((item) => item.id.startsWith('r')))).toEqual(ids(works('r', 16)));
  });

  it('hangs at most 2 works per artist, across both pools', () => {
    const featured = works('f', 6, 6); // one artist, six chosen works
    const recent = [
      ...featured.slice(0, 3), // the same works again: never twice
      { id: 'x1', ownerId: featured[0]?.ownerId ?? '' }, // a third work of theirs
      ...works('r', 30, 3),
    ];
    const wall = selectWall(featured, recent, { seed: SEED });

    const perArtist = new Map<string, number>();
    for (const item of wall) perArtist.set(item.ownerId, (perArtist.get(item.ownerId) ?? 0) + 1);
    expect(Math.max(...perArtist.values())).toBe(2);
    expect(new Set(wall.map((item) => item.id)).size).toBe(wall.length);
    expect(wall.filter((item) => item.id.startsWith('f'))).toHaveLength(2);
    expect(wall.map((item) => item.id)).not.toContain('x1');
    // The skipped featured slots are not handed to recent works: 2 + 16.
    expect(wall).toHaveLength(2 + WALL_RECENT_MAX);
  });

  it('does not fill featured places with recent works, nor the other way round', () => {
    expect(selectWall([], works('r', 40), { seed: SEED })).toHaveLength(WALL_RECENT_MAX);
    expect(selectWall(works('f', 40), [], { seed: SEED })).toHaveLength(WALL_FEATURED_MAX);
  });

  it('shows what there is when there is little', () => {
    expect(ids(selectWall(works('f', 1), works('r', 2), { seed: SEED }))).toEqual([
      'f0',
      'r0',
      'r1',
    ]);
    expect(selectWall([], [], { seed: SEED })).toEqual([]);
  });

  it('keeps the order all day and changes it the next day', () => {
    const featured = works('f', 8);
    const recent = works('r', 16);
    const today = selectWall(featured, recent, { seed: SEED }).map((item) => item.id);
    expect(selectWall(featured, recent, { seed: SEED }).map((item) => item.id)).toEqual(today);
    const tomorrow = selectWall(featured, recent, { seed: '2026-11-19' }).map((item) => item.id);
    expect(tomorrow).not.toEqual(today);
    expect([...tomorrow].sort()).toEqual([...today].sort());
  });
});

describe('seededShuffle', () => {
  it('is a permutation that does not touch its input', () => {
    const input = Array.from({ length: 50 }, (_, index) => index);
    const copy = [...input];
    const shuffled = seededShuffle(input, 'tohum');
    expect(input).toEqual(copy);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(input);
    expect(shuffled).not.toEqual(input);
  });
});

describe('wallDay', () => {
  it('turns the day at midnight in Istanbul, not in UTC', () => {
    // Istanbul is UTC+3 all year.
    expect(wallDay(new Date('2026-11-18T20:59:59Z'))).toBe('2026-11-18');
    expect(wallDay(new Date('2026-11-18T21:00:00Z'))).toBe('2026-11-19');
    expect(wallDay(new Date('2026-12-31T21:30:00Z'))).toBe('2027-01-01');
  });
});
