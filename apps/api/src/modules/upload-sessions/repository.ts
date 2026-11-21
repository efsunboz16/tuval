import { UPLOAD_SESSION_ARTWORKS_MAX, UPLOAD_SESSIONS_OPEN_MAX } from '@tuval/shared';
import { and, asc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworks, uploadSessions, user } from '../../db/schema';

export type UploadSessionRow = typeof uploadSessions.$inferSelect;

const OPEN = ['pending', 'claimed'] as const;

/**
 * Opens a session. The person's row is locked so two tabs opening at once still leave at
 * most three open; past that the oldest open ones are cancelled to make room.
 */
export async function insertUploadSession(
  db: Db,
  values: { userId: string; tokenHash: string; expiresAt: Date; userAgent: string | null },
  now: Date,
): Promise<UploadSessionRow> {
  return db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, values.userId)).for('update');
    const open = await tx
      .select({ id: uploadSessions.id })
      .from(uploadSessions)
      .where(
        and(
          eq(uploadSessions.userId, values.userId),
          inArray(uploadSessions.status, OPEN),
          gt(uploadSessions.expiresAt, now),
        ),
      )
      .orderBy(asc(uploadSessions.createdAt), asc(uploadSessions.id));
    const surplus = open.length - (UPLOAD_SESSIONS_OPEN_MAX - 1);
    if (surplus > 0) {
      await tx
        .update(uploadSessions)
        .set({ status: 'cancelled' })
        .where(
          inArray(
            uploadSessions.id,
            open.slice(0, surplus).map((row) => row.id),
          ),
        );
    }
    const [row] = await tx.insert(uploadSessions).values(values).returning();
    if (!row) throw new Error('upload session insert returned no row');
    return row;
  });
}

export async function findUploadSession(db: Db, id: string) {
  const [row] = await db.select().from(uploadSessions).where(eq(uploadSessions.id, id)).limit(1);
  return row;
}

/** The session's works, in the order they were drafted; deleted ones are left out. */
export async function listSessionArtworks(db: Db, ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: artworks.id,
      title: artworks.title,
      slug: artworks.slug,
      status: artworks.status,
    })
    .from(artworks)
    .where(and(inArray(artworks.id, ids), isNull(artworks.deletedAt)));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

export type ClaimOutcome =
  | { outcome: 'claimed'; session: UploadSessionRow }
  | { outcome: 'not-found' | 'mismatch' | 'expired' | 'taken' };

/** Claims a session by its token's hash: once, by its owner, before it expires. */
export async function claimUploadSession(
  db: Db,
  tokenHash: string,
  userId: string,
  expiresAt: Date,
  now: Date,
): Promise<ClaimOutcome> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(uploadSessions)
      .where(eq(uploadSessions.tokenHash, tokenHash))
      .for('update');
    if (!row) return { outcome: 'not-found' };
    if (row.userId !== userId) return { outcome: 'mismatch' };
    if (row.status === 'cancelled' || row.status === 'expired' || row.expiresAt <= now) {
      return { outcome: 'expired' };
    }
    if (row.status !== 'pending') return { outcome: 'taken' };
    const [claimed] = await tx
      .update(uploadSessions)
      .set({ status: 'claimed', claimedAt: now, expiresAt })
      .where(eq(uploadSessions.id, row.id))
      .returning();
    if (!claimed) throw new Error('claim update returned no row');
    return { outcome: 'claimed', session: claimed };
  });
}

/**
 * Adds a drafted work to the session, if it is still the person's claimed, live session
 * with room left. Runs in the draft's transaction; false means the draft must not stand.
 */
export async function appendSessionArtwork(
  tx: Db,
  sessionId: string,
  userId: string,
  artworkId: string,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(uploadSessions)
    .set({ artworkIds: sql`array_append(${uploadSessions.artworkIds}, ${artworkId}::uuid)` })
    .where(
      and(
        eq(uploadSessions.id, sessionId),
        eq(uploadSessions.userId, userId),
        eq(uploadSessions.status, 'claimed'),
        gt(uploadSessions.expiresAt, now),
        sql`cardinality(${uploadSessions.artworkIds}) < ${UPLOAD_SESSION_ARTWORKS_MAX}`,
      ),
    )
    .returning({ id: uploadSessions.id });
  return rows.length > 0;
}

/** Closes a claimed, live session whose works include all of `artworkIds`. */
export async function completeUploadSessionRow(
  db: Db,
  id: string,
  userId: string,
  artworkIds: string[],
  now: Date,
) {
  const [row] = await db
    .update(uploadSessions)
    .set({ status: 'completed', completedAt: now })
    .where(
      and(
        eq(uploadSessions.id, id),
        eq(uploadSessions.userId, userId),
        eq(uploadSessions.status, 'claimed'),
        gt(uploadSessions.expiresAt, now),
        sql`${uploadSessions.artworkIds} @> ${sql.param(artworkIds)}::uuid[]`,
      ),
    )
    .returning();
  return row;
}

/** Cancels an open session; undefined when it was not open. */
export async function cancelUploadSessionRow(db: Db, id: string, userId: string) {
  const [row] = await db
    .update(uploadSessions)
    .set({ status: 'cancelled' })
    .where(
      and(
        eq(uploadSessions.id, id),
        eq(uploadSessions.userId, userId),
        inArray(uploadSessions.status, OPEN),
      ),
    )
    .returning();
  return row;
}

/** `cleanup.expired-sessions`: open sessions past their time become `expired`. */
export async function expireUploadSessions(db: Db, now: Date): Promise<number> {
  const rows = await db
    .update(uploadSessions)
    .set({ status: 'expired' })
    .where(and(inArray(uploadSessions.status, OPEN), lte(uploadSessions.expiresAt, now)))
    .returning({ id: uploadSessions.id });
  return rows.length;
}
