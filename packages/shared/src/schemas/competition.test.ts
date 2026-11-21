import { describe, expect, it } from 'vitest';

import { competitionPhase, splitParagraphs, updateCompetitionSchema } from './competition';

describe('competitionPhase', () => {
  const now = new Date('2026-06-01T12:00:00Z');
  const at = (iso: string) => new Date(iso);

  it('follows the dates while published', () => {
    const base = { status: 'published' as const };
    expect(
      competitionPhase(
        {
          ...base,
          startsAt: at('2026-06-02T00:00:00Z'),
          submissionDeadline: at('2026-06-10T00:00:00Z'),
        },
        now,
      ),
    ).toBe('upcoming');
    expect(
      competitionPhase(
        {
          ...base,
          startsAt: at('2026-06-01T12:00:00Z'),
          submissionDeadline: at('2026-06-10T00:00:00Z'),
        },
        now,
      ),
    ).toBe('open');
    // The deadline itself closes it, before the sweep marks it.
    expect(
      competitionPhase(
        {
          ...base,
          startsAt: at('2026-05-01T00:00:00Z'),
          submissionDeadline: at('2026-06-01T12:00:00Z'),
        },
        now,
      ),
    ).toBe('judging');
  });

  it('keeps the stored end states', () => {
    const dates = { startsAt: null, submissionDeadline: null };
    expect(competitionPhase({ status: 'draft', ...dates }, now)).toBe('draft');
    expect(competitionPhase({ status: 'judging', ...dates }, now)).toBe('judging');
    expect(competitionPhase({ status: 'results_published', ...dates }, now)).toBe('results');
    expect(competitionPhase({ status: 'cancelled', ...dates }, now)).toBe('cancelled');
  });
});

describe('splitParagraphs', () => {
  it('splits at blank lines and drops empty ones', () => {
    expect(splitParagraphs('Bir.\nİki satır.\n\n  \n\nÜç.  \r\n\r\n')).toEqual([
      'Bir.\nİki satır.',
      'Üç.',
    ]);
    expect(splitParagraphs('   ')).toEqual([]);
  });
});

describe('updateCompetitionSchema', () => {
  it('needs the version it started from, and nothing else', () => {
    expect(updateCompetitionSchema.safeParse({}).success).toBe(false);
    expect(
      updateCompetitionSchema.safeParse({ expectedUpdatedAt: '2026-06-01T12:00:00.000Z' }).success,
    ).toBe(true);
  });
});
