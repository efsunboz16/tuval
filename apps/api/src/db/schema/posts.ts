import { POST_STATUSES, POST_TYPES, POST_VISIBILITIES } from '@tuval/shared';
import { desc, sql } from 'drizzle-orm';
import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { clubs } from './clubs';
import { competitions } from './competitions';
import { createdAt, id, updatedAt } from './columns';
import { liveEvents } from './live-events';

/** Tiptap's JSON document, as the editor saves it (ROADMAP 6.5). */
export type PostContent = Record<string, unknown>;

/** Club posts and platform editorials (ARCHITECTURE.md §5.7). */
export const posts = pgTable(
  'posts',
  {
    id: id(),
    /** null: a platform editorial. Clubs are soft deleted, so the row is never left dangling. */
    clubId: uuid().references(() => clubs.id, { onDelete: 'cascade' }),
    /** null once the author's account is gone: a club's post outlives its writer. */
    authorId: uuid().references(() => user.id, { onDelete: 'set null' }),
    type: text({ enum: POST_TYPES }).notNull(),
    title: text().notNull(),
    /** slugify(title) + short id. */
    slug: text().notNull().unique(),
    excerpt: text(),
    /** Public bucket: posts/{postId}/{sha8}.webp. */
    coverKey: text(),
    content: jsonb().$type<PostContent>().notNull(),
    /** Rendered from `content` and sanitised on save; served as is. */
    contentHtml: text().notNull(),
    visibility: text({ enum: POST_VISIBILITIES }).notNull(),
    status: text({ enum: POST_STATUSES }).notNull(),
    /** When a scheduled post goes out. */
    publishAt: timestamp({ withTimezone: true }),
    publishedAt: timestamp({ withTimezone: true }),
    pinnedUntil: timestamp({ withTimezone: true }),
    /** Chosen by a platform editor. */
    featuredAt: timestamp({ withTimezone: true }),
    eventStartsAt: timestamp({ withTimezone: true }),
    eventEndsAt: timestamp({ withTimezone: true }),
    eventLocation: text(),
    /** The competition a `competition` or `results` post presents (ROADMAP 6.7). */
    competitionId: uuid().references(() => competitions.id, { onDelete: 'set null' }),
    /** The live event an `event` post presents and follows (ROADMAP 11.1). */
    liveEventId: uuid().references(() => liveEvents.id, { onDelete: 'set null' }),
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // The magazine (ARCHITECTURE.md §5.9).
    index('posts_feed_idx')
      .on(table.status, table.visibility, desc(table.publishedAt))
      .where(sql`${table.deletedAt} is null`),
    // A club's posts tab.
    index('posts_club_idx')
      .on(table.clubId, desc(table.publishedAt))
      .where(sql`${table.deletedAt} is null`),
    // Scheduled posts whose time has come (`posts.sweep-scheduled`, every minute).
    index('posts_scheduled_idx')
      .on(table.publishAt)
      .where(sql`${table.status} = 'scheduled' and ${table.deletedAt} is null`),
  ],
);
