import { rankLiveWorks } from '@tuval/shared';
import { eq } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { liveEventSubmissions, liveEventVotes } from '../../db/schema';

/** The places as the votes give them now; the same votes always give the same places. */
export async function workOutPlaces(db: Db, eventId: string) {
  const [works, votes] = await Promise.all([
    db
      .select({
        id: liveEventSubmissions.id,
        submittedAt: liveEventSubmissions.submittedAt,
        hiddenAt: liveEventSubmissions.hiddenAt,
      })
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.eventId, eventId)),
    db
      .select({ submissionId: liveEventVotes.submissionId, score: liveEventVotes.score })
      .from(liveEventVotes)
      .where(eq(liveEventVotes.eventId, eventId)),
  ]);
  return rankLiveWorks(
    works.map((work) => ({
      id: work.id,
      submittedAt: work.submittedAt,
      hidden: work.hiddenAt !== null,
    })),
    votes,
  );
}

/** Works the places out and keeps them on the works, as whole numbers (ROADMAP 11.5). */
export async function writePlaces(db: Db, eventId: string, now: Date) {
  const placings = await workOutPlaces(db, eventId);
  for (const placing of placings) {
    await db
      .update(liveEventSubmissions)
      .set({
        rank: placing.rank,
        voteCount: placing.voteCount,
        scoreSum: placing.scoreSum,
        fiveCount: placing.fiveCount,
        updatedAt: now,
      })
      .where(eq(liveEventSubmissions.id, placing.submissionId));
  }
  return placings;
}
