import {
  CLUB_JOIN_POLICIES,
  CLUB_MEMBER_STATUSES,
  CLUB_ROLES,
  CLUB_STATUSES,
  CLUB_VISIBILITIES,
  SCHOOL_TYPES,
} from '@tuval/shared';
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { createdAt, id, updatedAt } from './columns';

/** School art clubs (ARCHITECTURE.md §5.6, ROADMAP 6.1). */
export const clubs = pgTable(
  'clubs',
  {
    id: id(),
    /** slugify(name) + short id, fixed at creation: links keep working after a rename. */
    slug: text().notNull().unique(),
    name: text().notNull(),
    schoolName: text().notNull(),
    schoolType: text({ enum: SCHOOL_TYPES }).notNull(),
    city: text(),
    /** normalize(city): the directory's city filter matches it whole. */
    cityKey: text(),
    description: text(),
    /** Public bucket, uploaded in ROADMAP 6.2. */
    logoKey: text(),
    coverKey: text(),
    visibility: text({ enum: CLUB_VISIBILITIES }).notNull(),
    joinPolicy: text({ enum: CLUB_JOIN_POLICIES }).notNull(),
    status: text({ enum: CLUB_STATUSES }).notNull(),
    /** A platform admin vouched for it (ROADMAP 6.9). */
    verifiedAt: timestamp({ withTimezone: true }),
    /** null once the creator's account is gone; the club belongs to its owner, not its creator. */
    createdBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    /** Active members, kept with every join and leave. */
    memberCount: integer().notNull().default(0),
    /** normalize(name + school + city); what search and the directory match against. */
    searchText: text().notNull(),
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // The directory: active, public clubs (ARCHITECTURE.md §5.9).
    index('clubs_directory_idx')
      .on(table.status, table.visibility, table.cityKey)
      .where(sql`${table.deletedAt} is null`),
    index('clubs_search_text_idx').using('gin', sql`${table.searchText} gin_trgm_ops`),
  ],
);

export const clubMembers = pgTable(
  'club_members',
  {
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text({ enum: CLUB_ROLES }).notNull(),
    status: text({ enum: CLUB_MEMBER_STATUSES }).notNull().default('active'),
    joinedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** The invite link used to join; its foreign key arrives with the invites table (ROADMAP 6.3). */
    inviteId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.clubId, table.userId] }),
    // Exactly one owner per club: at most one here, and the club is made with one.
    uniqueIndex('club_members_one_owner_idx')
      .on(table.clubId)
      .where(sql`${table.role} = 'owner'`),
    // A person's clubs (GET /me).
    index('club_members_user_idx').on(table.userId),
  ],
);
