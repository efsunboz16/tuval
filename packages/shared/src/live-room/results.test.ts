import type { LiveEventArchive, LiveEventResults } from '../schemas/live-event';
import { describe, expect, it } from 'vitest';

import { averageText, ownPlaceOf, placeLinesOf } from './results';

const person = (n: number) => ({
  userId: `0193a000-0000-7000-8000-00000000000${n}`,
  username: `ressam${n}`,
  firstName: 'Ressam',
  lastName: String(n),
});

const live: LiveEventResults = {
  revealed: 2,
  nextAt: null,
  placeCount: 5,
  rankedCount: 9,
  placings: [
    {
      ...person(4),
      rank: 4,
      submissionId: '0193a000-0000-7000-8000-0000000000a4',
      artworkId: '0193a000-0000-7000-8000-0000000000b4',
      average: 4.25,
      voteCount: 8,
      imageUrl: null,
      avatarUrl: null,
    },
    {
      ...person(5),
      rank: 5,
      submissionId: '0193a000-0000-7000-8000-0000000000a5',
      artworkId: '0193a000-0000-7000-8000-0000000000b5',
      average: 4,
      voteCount: 8,
      imageUrl: null,
      avatarUrl: null,
    },
  ],
  mine: null,
};

describe('the results on a phone', () => {
  it('writes averages the Turkish way, one decimal', () => {
    expect(averageText(4.25)).toBe('4,3');
    expect(averageText(4)).toBe('4,0');
    expect(averageText(null)).toBeNull();
  });

  it('lists the places revealed so far, best first', () => {
    expect(placeLinesOf(live, null).map((line) => [line.rank, line.name, line.average])).toEqual([
      [4, 'Ressam 4', '4,3'],
      [5, 'Ressam 5', '4,0'],
    ]);
  });

  it('prefers the archive once finished, with one’s own place', () => {
    const archive: LiveEventArchive = {
      submissionCount: 10,
      voteCount: 72,
      rankedCount: 9,
      placings: [{ ...person(1), rank: 1, average: 4.8, voteCount: 8, artwork: null }],
      mine: { rank: 7, average: 3.5, voteCount: 8 },
      resultsPostSlug: null,
    };
    expect(placeLinesOf(live, archive).map((line) => line.rank)).toEqual([1]);
    expect(ownPlaceOf(null, archive)).toEqual({ rank: 7, of: 9, average: '3,5', votes: 8 });
    expect(ownPlaceOf(live, null)).toBeNull();
  });
});
