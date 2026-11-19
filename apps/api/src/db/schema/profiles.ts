import {
  CONSENT_TYPES,
  PORTFOLIO_SCHEMA_VERSION,
  type PortfolioData,
  type ProfileLink,
} from '@tuval/shared';
import { sql } from 'drizzle-orm';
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

import { user } from './auth';
import { createdAt, id, updatedAt } from './columns';

export const profiles = pgTable(
  'profiles',
  {
    userId: uuid()
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Lowercase, validated by `usernameSchema` in @tuval/shared. */
    username: text().notNull().unique(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    title: text(),
    bio: text(),
    avatarKey: text(),
    coverKey: text(),
    city: text(),
    school: text(),
    links: jsonb().$type<ProfileLink[]>().notNull().default([]),
    /** Self-declared. Drives the protective defaults for under-18 profiles. */
    isMinor: boolean().notNull().default(false),
    /** normalize(name + username); what search matches against. */
    searchText: text().notNull(),
    usernameChangedAt: timestamp({ withTimezone: true }),
    /** Set when the welcome step (/hosgeldin) is completed. */
    onboardedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // Artist search (ROADMAP 5.6, ARCHITECTURE.md §5.9).
    index('profiles_search_text_idx').using('gin', sql`${table.searchText} gin_trgm_ops`),
  ],
);

export const PORTFOLIO_STATUSES = ['draft', 'published'] as const;

export const portfolios = pgTable('portfolios', {
  id: id(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: 'cascade' }),
  /** Puck-compatible block data; read through migratePortfolio(). */
  data: jsonb().$type<PortfolioData>().notNull(),
  schemaVersion: integer().notNull().default(PORTFOLIO_SCHEMA_VERSION),
  status: text({ enum: PORTFOLIO_STATUSES }).notNull().default('draft'),
  publishedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const consents = pgTable(
  'consents',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: text({ enum: CONSENT_TYPES }).notNull(),
    /** Version of the legal text that was accepted. */
    version: text().notNull(),
    acceptedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('consents_user_type_version_unique').on(table.userId, table.type, table.version),
    index('consents_user_id_idx').on(table.userId),
  ],
);
