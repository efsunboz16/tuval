import path from 'node:path';
import { tmpdir } from 'node:os';

import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworks, competitionEntries, competitions } from '../db/schema';
import { testLogger } from '../test/app';
import { createPerson, createTestClub, randomWord } from '../test/clubs';
import { useTestDb } from '../test/db';
import { createMemoryStorage } from '../test/storage';
import type { SeedCompetition } from './catalog';
import { seedCompetitions, seedCompetitionSlug } from './competitions';

const NOW = new Date('2026-11-17T12:00:00Z');
const DAY = 86_400_000;

describe('seedCompetitions', () => {
  const testDb = useTestDb();

  it('writes a competition with its entries once, and keeps it on the next run', async () => {
    const owner = await createPerson(testDb.db);
    const artist = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      members: [{ actor: artist, role: 'member' }],
    });
    const seedKey = `aic-${randomWord()}`;
    await testDb.db.insert(artworks).values({
      ownerId: artist.userId,
      title: 'Göl',
      slug: `gol-${randomWord(4)}`,
      medium: 'suluboya',
      visibility: 'public',
      status: 'ready',
      position: 'a0',
      aspectRatio: 1,
      searchText: 'gol',
      digitization: { seed: { key: seedKey } },
    });
    const competition: SeedCompetition = {
      key: `deneme-${randomWord()}`,
      club: club.slug,
      title: 'Su ve Işık',
      description: ['Suluboya çalışmalar.'],
      rules: ['Kişi başı bir eser.'],
      prizes: null,
      eligibility: 'club_members',
      allowedMedia: ['suluboya'],
      maxEntriesPerUser: 1,
      startsDay: -60,
      deadlineDay: -30,
      resultsDay: -20,
      status: 'results_published',
      entriesVisibility: 'after_deadline',
      adminsCanEnter: false,
      judges: [owner.username],
      coverArtwork: null,
      entries: [
        { artwork: seedKey, user: artist.username, statement: null, rank: 1, award: 'Birincilik' },
        { artwork: 'aic-missing', user: artist.username, statement: null, rank: null, award: null },
      ],
    };
    const options = {
      competitions: [competition],
      posts: [],
      storage: createMemoryStorage(),
      logger: testLogger,
      dir: path.join(tmpdir(), 'tuval-seed-none'),
      now: NOW,
    };

    const first = await seedCompetitions(testDb.db, options);
    expect(first.created).toEqual([competition.key]);
    expect(first.missingEntries).toEqual([`${competition.key}/aic-missing`]);

    const [row] = await testDb.db
      .select()
      .from(competitions)
      .where(eq(competitions.slug, seedCompetitionSlug(competition)));
    expect(row).toMatchObject({
      status: 'results_published',
      judges: [owner.userId],
      submissionDeadline: new Date(NOW.getTime() - 30 * DAY),
    });
    const entries = await testDb.db
      .select()
      .from(competitionEntries)
      .where(eq(competitionEntries.competitionId, row?.id ?? ''));
    expect(entries.map((entry) => [entry.rank, entry.award])).toEqual([[1, 'Birincilik']]);

    const second = await seedCompetitions(testDb.db, options);
    expect(second.existing).toEqual([competition.key]);
    expect(
      await testDb.db
        .select()
        .from(competitionEntries)
        .where(eq(competitionEntries.competitionId, row?.id ?? '')),
    ).toHaveLength(1);
  });
});
