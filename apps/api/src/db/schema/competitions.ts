import {
  COMPETITION_ELIGIBILITIES,
  COMPETITION_ENTRIES_VISIBILITIES,
  COMPETITION_ENTRY_STATUSES,
  COMPETITION_STATUSES,
  type Medium,
} from '@tuval/shared';
import { desc, sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { artworks } from './artworks';
import { user } from './auth';
import { clubs } from './clubs';
import { createdAt, id, updatedAt } from './columns';

/**
 * A club's competitions (ARCHITECTURE.md §5.7, §8.6; ROADMAP 6.7). "Open" and "closed" are
 * derived from the dates, never stored. Dates may be empty while it is a draft; publishing
 * needs them. Its announcement and results posts point here (`posts.competitionId`).
 */
export const competitions = pgTable(
  'competitions',
  {
    id: id(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    /** slugify(title) + short id; follows the title until published. */
    slug: text().notNull().unique(),
    /** Public bucket: competitions/{id}/{sha8}.webp, POST_COVER_SIZE. */
    coverKey: text(),
    /** Paragraphs of plain text. */
    description: jsonb().$type<string[]>().notNull().default([]),
    rules: jsonb().$type<string[]>().notNull().default([]),
    prizes: text(),
    eligibility: text({ enum: COMPETITION_ELIGIBILITIES }).notNull().default('club_members'),
    /** null: any technique. */
    allowedMedia: text().array().$type<Medium[]>(),
    maxEntriesPerUser: integer().notNull().default(1),
    startsAt: timestamp({ withTimezone: true }),
    submissionDeadline: timestamp({ withTimezone: true }),
    resultsAt: timestamp({ withTimezone: true }),
    status: text({ enum: COMPETITION_STATUSES }).notNull().default('draft'),
    entriesVisibility: text({ enum: COMPETITION_ENTRIES_VISIBILITIES })
      .notNull()
      .default('after_deadline'),
    adminsCanEnter: boolean().notNull().default(false),
    /** User ids, from the club's admins and owner; judges never enter. */
    judges: uuid().array().notNull().default([]),
    /** null once the account is gone. */
    createdBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    publishedAt: timestamp({ withTimezone: true }),
    /** The day-before reminder went out (ROADMAP 6.8); set once, by the deadline sweep. */
    reminderSentAt: timestamp({ withTimezone: true }),
    /** Only drafts are deleted; a published competition is cancelled instead. */
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // /yarismalar and the deadline sweep (ARCHITECTURE.md §5.9).
    index('competitions_status_deadline_idx')
      .on(table.status, table.submissionDeadline)
      .where(sql`${table.deletedAt} is null`),
    // A club's competitions tab and its management.
    index('competitions_club_idx')
      .on(table.clubId, desc(table.createdAt))
      .where(sql`${table.deletedAt} is null`),
  ],
);

/** Entries: one work at most once per competition; withdrawing keeps the row. */
export const competitionEntries = pgTable(
  'competition_entries',
  {
    id: id(),
    competitionId: uuid()
      .notNull()
      .references(() => competitions.id, { onDelete: 'cascade' }),
    artworkId: uuid()
      .notNull()
      .references(() => artworks.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The artist's words on the work, up to COMPETITION_STATEMENT_MAX. */
    statement: text(),
    status: text({ enum: COMPETITION_ENTRY_STATUSES }).notNull().default('submitted'),
    /** The jury's shortlist. */
    shortlistedAt: timestamp({ withTimezone: true }),
    /** Set while judging; final once results are out. */
    rank: integer(),
    award: text(),
    submittedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique('competition_entries_competition_artwork_unique').on(
      table.competitionId,
      table.artworkId,
    ),
    index('competition_entries_competition_idx').on(table.competitionId, table.status),
    // A person's entries (limits, their page).
    index('competition_entries_user_idx').on(table.userId),
    // A work's awards and whether it is entered.
    index('competition_entries_artwork_idx').on(table.artworkId),
  ],
);
