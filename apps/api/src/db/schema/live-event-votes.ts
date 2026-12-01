import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { id } from './columns';
import { liveEventSubmissions } from './live-event-submissions';
import { liveEvents } from './live-events';

/**
 * Scores given on the stage (EVENTS.md §5; ROADMAP 11.4): one per person for each work,
 * taken only while its slide is up. Kept as given, so results can be worked out again.
 */
export const liveEventVotes = pgTable(
  'live_event_votes',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => liveEvents.id, { onDelete: 'cascade' }),
    submissionId: uuid()
      .notNull()
      .references(() => liveEventSubmissions.id, { onDelete: 'cascade' }),
    voterId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    score: smallint().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('live_event_votes_submission_voter_unique').on(table.submissionId, table.voterId),
    index('live_event_votes_event_idx').on(table.eventId, table.submissionId),
    check('live_event_votes_score_check', sql`${table.score} between 1 and 5`),
  ],
);
