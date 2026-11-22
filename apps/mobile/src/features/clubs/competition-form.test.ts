import type { ManagedCompetition } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { checkCompetition, competitionPatch, competitionValuesOf } from './competition-form';

const competition: ManagedCompetition = {
  id: '01a1fe24-59f4-734e-a9ed-16fbc0bd33ac',
  slug: 'kis-isigi-t7k2',
  title: 'Kış Işığı',
  coverUrl: null,
  club: { slug: 'islak-kagit', name: 'Islak Kâğıt', logoUrl: null },
  phase: 'open',
  status: 'published',
  startsAt: '2026-11-22T12:00:00.000Z',
  submissionDeadline: '2026-11-29T20:59:00Z',
  resultsAt: null,
  description: 'Işığı anlatan eserler.',
  rules: ['Eser sana ait olmalı.'],
  prizes: null,
  eligibility: 'all_users',
  allowedMedia: null,
  maxEntriesPerUser: 2,
  entriesVisibility: 'always',
  adminsCanEnter: false,
  judges: [],
  entryCount: 0,
  postSlug: null,
  resultsPostSlug: null,
  updatedAt: '2026-11-22T12:00:00.000Z',
};

describe('competition form', () => {
  it('sends nothing but the version when nothing changed', () => {
    const check = checkCompetition(competitionValuesOf(competition));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(competitionPatch(competition, check.input)).toEqual({
      expectedUpdatedAt: competition.updatedAt,
    });
  });

  it('sends only the changed fields', () => {
    const values = {
      ...competitionValuesOf(competition),
      title: ' Kış Işığı 2026 ',
      rules: 'Eser sana ait olmalı.\n\nEn çok iki eser.',
      submissionDeadline: '30.11.2026',
    };
    const check = checkCompetition(values);
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(competitionPatch(competition, check.input)).toEqual({
      expectedUpdatedAt: competition.updatedAt,
      title: 'Kış Işığı 2026',
      rules: ['Eser sana ait olmalı.', 'En çok iki eser.'],
      submissionDeadline: '2026-11-30T20:59:00.000Z',
    });
  });

  it('names the fields to fix', () => {
    const check = checkCompetition({
      ...competitionValuesOf(competition),
      title: '  ',
      startsAt: '30.11.2026',
      submissionDeadline: '29.11.2026',
      resultsAt: 'sonra',
    });
    expect(check).toEqual({ ok: false, fields: ['resultsAt', 'submissionDeadline', 'title'] });
  });

  it('clears an emptied date', () => {
    const check = checkCompetition({ ...competitionValuesOf(competition), startsAt: '' });
    expect(check.ok && check.input.startsAt).toBeNull();
  });
});
