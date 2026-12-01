import {
  LIVE_EVENT_AUDIENCES,
  LIVE_EVENT_PARTICIPANT_STATUSES,
  LIVE_EVENT_STATUSES,
  LIVE_EVENT_TYPES,
  type LiveEventSettings,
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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { clubs } from './clubs';
import { createdAt, id, updatedAt } from './columns';

/**
 * A club's live events (docs/EVENTS.md §5; ROADMAP 11.1). Its event post points here
 * (`posts.liveEventId`) and follows it. Every state change is written here first; the
 * live channel (11.2) only tells people about it.
 */
export const liveEvents = pgTable(
  'live_events',
  {
    id: id(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    type: text({ enum: LIVE_EVENT_TYPES }).notNull(),
    title: text().notNull(),
    /** slugify(title) + short id; follows the title until published. */
    slug: text().notNull().unique(),
    /** Paragraphs of plain text. */
    description: jsonb().$type<string[]>().notNull().default([]),
    /** Public bucket: live-events/{id}/{sha8}.webp, POST_COVER_SIZE. */
    coverKey: text(),
    /** A room or hall; goes to the event post. */
    location: text(),
    audience: text({ enum: LIVE_EVENT_AUDIENCES }).notNull().default('club_members'),
    /** ≤ EVENT_MAX_CAPACITY. */
    capacity: integer().notNull().default(30),
    /** The type's settings (`liveEventSettingsSchema`); its `type` matches the row's. */
    settings: jsonb().$type<LiveEventSettings>().notNull(),
    status: text({ enum: LIVE_EVENT_STATUSES }).notNull().default('draft'),
    scheduledAt: timestamp({ withTimezone: true }),
    /** Six digits, valid while the lobby is open. */
    joinCode: text(),
    lobbyOpenedAt: timestamp({ withTimezone: true }),
    // The phases' times and the stage (11.2–11.5).
    drawingStartedAt: timestamp({ withTimezone: true }),
    drawingEndsAt: timestamp({ withTimezone: true }),
    submitClosesAt: timestamp({ withTimezone: true }),
    votingStartedAt: timestamp({ withTimezone: true }),
    resultsAt: timestamp({ withTimezone: true }),
    /** The slide on the stage (11.4), from 0; the slide count once the last is over. */
    slideIndex: integer(),
    slideStartedAt: timestamp({ withTimezone: true }),
    /** Works on show: those not taken off the stage. */
    slideCount: integer().notNull().default(0),
    paused: boolean().notNull().default(false),
    /** When the slide was paused; resuming moves its start on by the pause. */
    pausedAt: timestamp({ withTimezone: true }),
    /** When the slide before the current one ended: its votes are taken a moment longer. */
    previousSlideEndedAt: timestamp({ withTimezone: true }),
    /** Places revealed on the stage so far (11.5), from the fifth up. */
    resultsRevealed: integer().notNull().default(0),
    /** Grows with every change people see live; the channel's messages carry it (11.2). */
    revision: integer().notNull().default(0),
    /** null once the account is gone. */
    createdBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    publishedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    /** Only drafts are deleted; a published event is cancelled instead. */
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // A club's tab and its management.
    index('live_events_club_idx')
      .on(table.clubId, desc(table.createdAt))
      .where(sql`${table.deletedAt} is null`),
    // The lists under /yarismalar.
    index('live_events_status_scheduled_idx')
      .on(table.status, table.scheduledAt)
      .where(sql`${table.deletedAt} is null`),
    // A code points at one open lobby.
    uniqueIndex('live_events_join_code_idx')
      .on(table.joinCode)
      .where(sql`${table.status} = 'lobby' and ${table.deletedAt} is null`),
  ],
);

/** Who joined; leaving keeps the row (`left`), joining again brings it back. */
export const liveEventParticipants = pgTable(
  'live_event_participants',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => liveEvents.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text({ enum: LIVE_EVENT_PARTICIPANT_STATUSES }).notNull().default('joined'),
    joinedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique('live_event_participants_event_user_unique').on(table.eventId, table.userId),
    index('live_event_participants_event_idx').on(table.eventId, table.status, table.joinedAt),
    // A person's events.
    index('live_event_participants_user_idx').on(table.userId),
  ],
);

/**
 * What happened, when, by whom (EVENTS.md §5): appended to, never changed. "Who sent
 * what, when" is answered from here.
 */
export const liveEventLog = pgTable(
  'live_event_log',
  {
    id: id(),
    eventId: uuid()
      .notNull()
      .references(() => liveEvents.id, { onDelete: 'cascade' }),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** null: the server (a timed step) or a deleted account. */
    actorId: uuid().references(() => user.id, { onDelete: 'set null' }),
    kind: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [index('live_event_log_event_idx').on(table.eventId, table.at)],
);
