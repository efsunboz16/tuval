import {
  LIVE_EVENT_TOP,
  type LiveEventArchive,
  type LiveEventArchivePlacing,
  type LiveEventDetail,
} from '@tuval/shared';
import { and, eq, isNull } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { posts } from '../../db/schema';
import { can } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { findArtworkForViewing } from '../artworks/repository';
import { resourceOf, toSummaries } from '../artworks/service';
import { listSubmissions } from './repository';
import { getLiveEvent } from './service';
import { tallyOf } from './state';

/**
 * A finished event's page is its archive (ROADMAP 11.5, EVENTS.md §3.8): the first five
 * with their names, averages and votes, and how many works and votes there were. A work
 * is shown only to those its own visibility lets see it (event works start private);
 * the participant sees their own place. The full ranking stays with the organisers.
 */
export async function liveEventArchive(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  eventId: string,
): Promise<LiveEventArchive> {
  const works = await listSubmissions(db, eventId);
  const top = works
    .filter(({ submission: { rank } }) => rank !== null && rank <= LIVE_EVENT_TOP)
    .sort((a, b) => (a.submission.rank ?? 0) - (b.submission.rank ?? 0));
  const placings: LiveEventArchivePlacing[] = [];
  for (const work of top) {
    const found = await findArtworkForViewing(db, work.submission.artworkId);
    const visible =
      found && can(actor, 'artwork.view', resourceOf(found.artwork, found.ownerPublic));
    const [artwork] = found && visible ? await toSummaries(db, storage, [found]) : [];
    const { average, voteCount } = tallyOf(work.submission);
    placings.push({
      userId: work.submission.userId,
      username: work.username,
      firstName: work.firstName,
      lastName: work.lastName,
      rank: work.submission.rank ?? 0,
      average,
      voteCount,
      artwork: artwork ?? null,
    });
  }
  const own = actor ? works.find((work) => work.submission.userId === actor.userId) : undefined;
  const [post] = await db
    .select({ slug: posts.slug })
    .from(posts)
    .where(and(eq(posts.liveEventId, eventId), eq(posts.type, 'results'), isNull(posts.deletedAt)));
  return {
    submissionCount: works.length,
    // Votes that counted: not those for works taken off the stage.
    voteCount: works.reduce(
      (sum, work) => sum + (work.submission.rank === null ? 0 : (work.submission.voteCount ?? 0)),
      0,
    ),
    rankedCount: works.filter((work) => work.submission.rank !== null).length,
    placings,
    mine: own
      ? (({ rank, average, voteCount }) => ({ rank, average, voteCount }))(tallyOf(own.submission))
      : null,
    resultsPostSlug: post?.slug ?? null,
  };
}

/** GET /live-events/:slug, with the archive once the event is finished. */
export async function getLiveEventPage(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
): Promise<LiveEventDetail> {
  const detail = await getLiveEvent(db, actor, slug);
  if (detail.status !== 'finished') return detail;
  return { ...detail, results: await liveEventArchive(db, storage, actor, detail.id) };
}
