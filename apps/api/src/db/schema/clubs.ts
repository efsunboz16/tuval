import {
  CLUB_ARTWORK_STATUSES,
  CLUB_JOIN_POLICIES,
  CLUB_MEMBER_STATUSES,
  CLUB_ROLES,
  CLUB_STATUSES,
  CLUB_VISIBILITIES,
  INVITE_ROLES,
  JOIN_REQUEST_STATUSES,
  SCHOOL_TYPES,
} from '@tuval/shared';
import { desc, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { artworks } from './artworks';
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
    /** The invite link used to join (ROADMAP 6.3); kept when the link itself is gone. */
    inviteId: uuid().references((): AnyPgColumn => clubInvites.id, { onDelete: 'set null' }),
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

/**
 * Invite links (ARCHITECTURE.md §5.6, §8.4; ROADMAP 6.3). The token is stored as is so
 * admins can copy the link again: it is a capability bounded by its expiry, its use limit
 * and revocation.
 */
export const clubInvites = pgTable(
  'club_invites',
  {
    id: id(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    /** 128 random bits, base62. */
    token: text().notNull().unique(),
    /** The club's own note, e.g. "2026 Güz dönemi". */
    label: text(),
    grantsRole: text({ enum: INVITE_ROLES }).notNull(),
    /** null: no limit. */
    maxUses: integer(),
    useCount: integer().notNull().default(0),
    /** null: until revoked. */
    expiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    /** null once the admin's account is gone; the link stays the club's. */
    createdBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // The club's links in its management, newest first.
  (table) => [index('club_invites_club_idx').on(table.clubId, desc(table.createdAt))],
);

/**
 * Asking to join a `request` club (ARCHITECTURE.md §5.6; ROADMAP 6.4). Answered requests
 * stay as the record; one person waits on at most one request per club.
 */
export const clubJoinRequests = pgTable(
  'club_join_requests',
  {
    id: id(),
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    message: text(),
    status: text({ enum: JOIN_REQUEST_STATUSES }).notNull().default('pending'),
    /** null once the admin's account is gone. */
    reviewedBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    reviewedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('club_join_requests_one_pending_idx')
      .on(table.clubId, table.userId)
      .where(sql`${table.status} = 'pending'`),
    // The club's waiting requests, oldest first.
    index('club_join_requests_club_idx').on(table.clubId, table.status, table.createdAt),
  ],
);

/**
 * Members' own works in the club's gallery (ROADMAP 6.6). A work shows while it is
 * visible to others and its artist is an active member; leaving hides, never deletes.
 */
export const clubArtworks = pgTable(
  'club_artworks',
  {
    clubId: uuid()
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    artworkId: uuid()
      .notNull()
      .references(() => artworks.id, { onDelete: 'cascade' }),
    /** null once the account is gone. */
    addedBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    status: text({ enum: CLUB_ARTWORK_STATUSES }).notNull().default('approved'),
    addedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.clubId, table.artworkId] }),
    // The gallery tab, newest first.
    index('club_artworks_club_idx').on(table.clubId, desc(table.addedAt)),
    // The clubs a work is in, for refreshing their pages when it changes.
    index('club_artworks_artwork_idx').on(table.artworkId),
  ],
);
