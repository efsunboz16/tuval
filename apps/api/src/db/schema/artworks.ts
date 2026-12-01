import { ARTWORK_STATUSES, ARTWORK_VISIBILITIES, MEDIUMS, SURFACES } from '@tuval/shared';
import { desc, sql } from 'drizzle-orm';
import {
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { liveEvents } from './live-events';
import { uploadSessions } from './upload-sessions';
import { createdAt, id, updatedAt } from './columns';

/**
 * Text compared byte by byte. Order keys (fractional indexing) rely on it: a language
 * collation such as en_US would sort "B0" between "a0" and "c0".
 */
const byteOrderText = customType<{ data: string }>({
  dataType: () => 'text COLLATE "C"',
});

/** Centimetres and ratios: exact decimals in the database, numbers in TypeScript. */
const decimal = () => numeric({ mode: 'number' });

/** Pipeline version, detected corners, settings and quality score (DIGITIZATION.md). */
export type ArtworkDigitization = Record<string, unknown>;

export const artworks = pgTable(
  'artworks',
  {
    id: id(),
    ownerId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    /** slugify(title) + short id; readable URL part, not unique on its own. */
    slug: text().notNull(),
    description: text(),
    year: integer(),
    medium: text({ enum: MEDIUMS }).notNull(),
    mediumNote: text(),
    surface: text({ enum: SURFACES }),
    heightCm: decimal(),
    widthCm: decimal(),
    depthCm: decimal(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    visibility: text({ enum: ARTWORK_VISIBILITIES }).notNull(),
    /** When the artist last agreed to show the work in the public gallery. */
    publicConsentAt: timestamp({ withTimezone: true }),
    status: text({ enum: ARTWORK_STATUSES }).notNull(),
    /** Fractional index within the owner's portfolio. */
    position: byteOrderText().notNull(),
    /** width / height; from the declared file until the pipeline measures the real image. */
    aspectRatio: decimal().notNull(),
    dominantColor: text(),
    palette: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    wallTint: text(),
    thumbhash: text(),
    digitization: jsonb().$type<ArtworkDigitization>(),
    /** The QR upload session that brought the work in (ROADMAP 7.1). */
    uploadSessionId: uuid().references(() => uploadSessions.id, { onDelete: 'set null' }),
    /** Sent to this live event (ROADMAP 11.3): its page says so, and it stays while it runs. */
    liveEventId: uuid().references(() => liveEvents.id, { onDelete: 'set null' }),
    /** First time the work became visible to others while ready. */
    publishedAt: timestamp({ withTimezone: true }),
    featuredAt: timestamp({ withTimezone: true }),
    featuredBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    likeCount: integer().notNull().default(0),
    viewCount: integer().notNull().default(0),
    /** normalize(title + tags); what search matches against. */
    searchText: text().notNull(),
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // General gallery (ARCHITECTURE.md §5.9).
    index('artworks_gallery_idx')
      .on(table.status, table.visibility, desc(table.publishedAt))
      .where(sql`${table.deletedAt} is null`),
    // Portfolio order.
    index('artworks_owner_position_idx').on(table.ownerId, table.position),
    index('artworks_tags_idx').using('gin', table.tags),
    index('artworks_search_text_idx').using('gin', sql`${table.searchText} gin_trgm_ops`),
  ],
);

export const ARTWORK_ASSET_KINDS = ['original', 'digitized', 'variant', 'raw_frame'] as const;
export const ARTWORK_ASSET_VARIANTS = ['w320', 'w640', 'w1280', 'w2048', 'og'] as const;
export const ARTWORK_ASSET_FORMATS = ['jpeg', 'webp', 'avif'] as const;
export const ASSET_BUCKETS = ['private', 'public'] as const;

export const artworkAssets = pgTable(
  'artwork_assets',
  {
    id: id(),
    artworkId: uuid()
      .notNull()
      .references(() => artworks.id, { onDelete: 'cascade' }),
    kind: text({ enum: ARTWORK_ASSET_KINDS }).notNull(),
    variant: text({ enum: ARTWORK_ASSET_VARIANTS }),
    format: text({ enum: ARTWORK_ASSET_FORMATS }).notNull(),
    bucket: text({ enum: ASSET_BUCKETS }).notNull(),
    storageKey: text().notNull().unique(),
    width: integer().notNull(),
    height: integer().notNull(),
    bytes: integer().notNull(),
    sha256: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('artwork_assets_artwork_id_idx').on(table.artworkId)],
);

export const likes = pgTable(
  'likes',
  {
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    artworkId: uuid()
      .notNull()
      .references(() => artworks.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.artworkId] }),
    // "Who liked this", and removing likes with the artwork.
    index('likes_artwork_id_idx').on(table.artworkId),
  ],
);
