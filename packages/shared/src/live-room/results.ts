import type { LiveEventArchive, LiveEventResults } from '../schemas/live-event';

/** "4,2" — an average as people read it, one decimal, Turkish comma. */
export function averageText(average: number | null): string | null {
  if (average === null) return null;
  return average.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** A place as one line: who, the place and the score. */
export interface PlaceLine {
  key: string;
  rank: number;
  name: string;
  average: string | null;
  votes: number;
}

/**
 * The places a phone shows (ROADMAP 11.5): while the stage reveals them, those revealed
 * so far; once finished, the archive's first five. Best first.
 */
export function placeLinesOf(
  live: LiveEventResults | null,
  archive: LiveEventArchive | null,
): PlaceLine[] {
  const placings = archive?.placings ?? live?.placings ?? [];
  return placings.map((placing) => ({
    key: `${placing.rank}-${placing.userId}`,
    rank: placing.rank,
    name: `${placing.firstName} ${placing.lastName}`.trim(),
    average: averageText(placing.average),
    votes: placing.voteCount,
  }));
}

/** One's own place, from the archive (or the channel once finished). */
export function ownPlaceOf(
  live: LiveEventResults | null,
  archive: LiveEventArchive | null,
): { rank: number | null; of: number; average: string | null; votes: number } | null {
  const mine = archive?.mine ?? live?.mine ?? null;
  if (!mine) return null;
  return {
    rank: mine.rank,
    of: archive?.rankedCount ?? live?.rankedCount ?? 0,
    average: averageText(mine.average),
    votes: mine.voteCount,
  };
}
