import { index, integer, text, timestamp, unique, uuid, pgTable } from 'drizzle-orm/pg-core';

import { artworks } from './artworks';
import { user } from './auth';
import { createdAt, id, updatedAt } from './columns';
import { liveEvents } from './live-events';

/**
 * The work each participant sent to a live event (EVENTS.md §5; ROADMAP 11.3): one per
 * person, replaced until the grace for photos is over. The work itself is an artwork of
 * theirs (private by default); the phone's corrected image stands in for it until the
 * server's digitization is done.
 */
export const liveEventSubmissions = pgTable(
  'live_event_submissions',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => liveEvents.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    artworkId: uuid()
      .notNull()
      .references(() => artworks.id, { onDelete: 'cascade' }),
    /** When the photo reached storage, by the server's clock. */
    submittedAt: timestamp({ withTimezone: true }).notNull(),
    /** Set when a later work took the place of an earlier one. */
    replacedAt: timestamp({ withTimezone: true }),
    /** Private bucket: the phone's own corrected image (raw/{artworkId}/preview.jpg). */
    previewKey: text().notNull(),
    /** Its place among the slides (11.4); null until voting starts. */
    slideOrder: integer(),
    /** Taken off the stage by the organiser (11.4), with who did it. */
    hiddenAt: timestamp({ withTimezone: true }),
    hiddenBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    // The results (11.5), worked out from `live_event_votes` when they open; whole numbers,
    // so the average is exact. `rank` null: not placed (taken off the stage).
    rank: integer(),
    voteCount: integer(),
    scoreSum: integer(),
    fiveCount: integer(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique('live_event_submissions_event_user_unique').on(table.eventId, table.userId),
    index('live_event_submissions_event_idx').on(table.eventId, table.submittedAt),
    index('live_event_submissions_artwork_idx').on(table.artworkId),
  ],
);
