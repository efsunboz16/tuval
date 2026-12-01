import { LIVE_EVENT_TOP, type ArtworkDetail } from '@tuval/shared';
import { eq } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { liveEventSubmissions } from '../../db/schema';
import { AppError } from '../../lib/errors';
import type { Actor } from '../../lib/session';
import { findLiveEventById } from './repository';
import { eventFor } from './service';

/**
 * The live event a work was sent to, as its page shows it (EVENTS.md §7, ROADMAP 11.5):
 * "Etkinlik: X", and its place once the event is finished and the work is among the first
 * five. Only for those who may see the event.
 */
export async function liveEventOfArtwork(
  db: Db,
  actor: Actor | null,
  artwork: { id: string; liveEventId: string | null },
): Promise<ArtworkDetail['liveEvent']> {
  if (!artwork.liveEventId) return null;
  const event = await findLiveEventById(db, artwork.liveEventId);
  if (!event) return null;
  try {
    await eventFor(db, actor, event);
  } catch (error) {
    if (error instanceof AppError) return null;
    throw error;
  }
  let rank: number | null = null;
  if (event.status === 'finished') {
    const [work] = await db
      .select({ rank: liveEventSubmissions.rank })
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.artworkId, artwork.id));
    if (work?.rank !== null && work?.rank !== undefined && work.rank <= LIVE_EVENT_TOP) {
      rank = work.rank;
    }
  }
  return { slug: event.slug, title: event.title, rank };
}
