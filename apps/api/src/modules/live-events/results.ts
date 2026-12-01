import {
  LIVE_EVENT_TOP,
  postContentSchema,
  rankLiveWorks,
  slugWithId,
  type LiveEventShared,
  type LiveEventState,
  type RevealLiveResultInput,
} from '@tuval/shared';
import { and, eq, isNull } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworks, liveEventSubmissions, liveEventVotes, posts, profiles } from '../../db/schema';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import { renderPostHtml } from '../../lib/post-html';
import type { Actor } from '../../lib/session';
import { excerptOf, resultsContent } from '../competitions/post-content';
import { notifyLiveResults } from '../notifications/notify';
import { insertPost } from '../posts/repository';
import { lockLiveEvent, type LiveEvent } from './repository';
import { organise, slideOf, type RunDeps } from './run';
import { managed, notifyLiveEvent, notifyPost, postVisibility } from './service';

/**
 * The results (ROADMAP 11.5, EVENTS.md §3.7). Once every slide has been shown, the
 * organiser opens them: the places are worked out from the votes once (`rankLiveWorks`)
 * and written on the works. The stage then reveals the first five one at a time, from the
 * fifth up; phones see only what the stage has shown. With the last place out the event
 * is finished: the works carry their badge, everyone who sent a work is told, and the
 * page becomes its archive. The organiser may then share the results with the club.
 */

export interface ResultsDeps extends RunDeps {
  logger: Logger;
}

/** The places as the votes give them now; the same votes always give the same places. */
export async function workOutPlaces(db: Db, eventId: string) {
  const [works, votes] = await Promise.all([
    db
      .select({
        id: liveEventSubmissions.id,
        submittedAt: liveEventSubmissions.submittedAt,
        hiddenAt: liveEventSubmissions.hiddenAt,
      })
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.eventId, eventId)),
    db
      .select({ submissionId: liveEventVotes.submissionId, score: liveEventVotes.score })
      .from(liveEventVotes)
      .where(eq(liveEventVotes.eventId, eventId)),
  ]);
  return rankLiveWorks(
    works.map((work) => ({
      id: work.id,
      submittedAt: work.submittedAt,
      hidden: work.hiddenAt !== null,
    })),
    votes,
  );
}

/** How many places the show reveals: the first five, or fewer works. */
async function placeCountOf(db: Db, eventId: string) {
  const placed = await db
    .select({ rank: liveEventSubmissions.rank })
    .from(liveEventSubmissions)
    .where(eq(liveEventSubmissions.eventId, eventId));
  return Math.min(LIVE_EVENT_TOP, placed.filter((row) => row.rank !== null).length);
}

/** Badges, lists and the people: what a finished event sets off. */
async function finished(
  deps: ResultsDeps,
  event: LiveEvent,
  club: Parameters<typeof notifyLiveEvent>[1],
) {
  notifyLiveEvent(deps.revalidator, club);
  const winners = await deps.db
    .select({
      artworkId: liveEventSubmissions.artworkId,
      username: profiles.username,
      rank: liveEventSubmissions.rank,
    })
    .from(liveEventSubmissions)
    .innerJoin(profiles, eq(profiles.userId, liveEventSubmissions.userId))
    .where(eq(liveEventSubmissions.eventId, event.id));
  for (const work of winners) {
    if (work.rank === null || work.rank > LIVE_EVENT_TOP) continue;
    deps.revalidator.notify({
      type: 'artwork',
      artworkId: work.artworkId,
      username: work.username,
      inGallery: false,
    });
  }
  await notifyLiveResults(deps.db, deps.logger, club, event, LIVE_EVENT_TOP);
}

/**
 * POST /live-events/:id/open-results: every slide shown, the places are worked out from
 * the votes and kept on the works. Nothing is revealed yet. With no work to place, the
 * event is finished at once. Opening again changes nothing.
 */
export async function openResults(
  deps: ResultsDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state, before, after, club } = await organise(deps, actor, id, now, async (event, tx) => {
    if (event.status === 'results' || event.status === 'finished') return null;
    const at = event.status === 'voting' ? slideOf(event, now) : null;
    if (!at?.done) {
      throw new AppError('LIVE_EVENT_RESULTS_NOT_READY', 'Results open once every slide is shown');
    }
    const placings = await workOutPlaces(tx, event.id);
    for (const placing of placings) {
      await tx
        .update(liveEventSubmissions)
        .set({
          rank: placing.rank,
          voteCount: placing.voteCount,
          scoreSum: placing.scoreSum,
          fiveCount: placing.fiveCount,
          updatedAt: now,
        })
        .where(eq(liveEventSubmissions.id, placing.submissionId));
    }
    const ranked = placings.filter((placing) => placing.rank !== null).length;
    return {
      values: {
        status: ranked === 0 ? 'finished' : 'results',
        resultsAt: now,
        resultsRevealed: 0,
      },
      kind: 'results_opened',
      payload: {
        places: placings.map(({ submissionId, rank, voteCount, scoreSum, fiveCount }) => ({
          submissionId,
          rank,
          voteCount,
          scoreSum,
          fiveCount,
        })),
      },
    };
  });
  if (before.status !== after.status && after.status === 'finished') {
    await finished(deps, after, club);
  } else if (before.status !== after.status) {
    notifyLiveEvent(deps.revalidator, club);
  }
  return state;
}

/**
 * POST /live-events/:id/reveal-result: the next place comes up on the stage, from the
 * fifth up. Names how many were out, so a double click reveals one. The last one finishes
 * the event.
 */
export async function revealResult(
  deps: ResultsDeps,
  actor: Actor | null,
  id: string,
  { revealed }: RevealLiveResultInput,
  now = new Date(),
): Promise<LiveEventState> {
  const { state, before, after, club } = await organise(deps, actor, id, now, async (event, tx) => {
    if (event.status === 'finished') return null;
    if (event.status !== 'results') {
      throw new AppError('LIVE_EVENT_RESULTS_NOT_READY', 'Places are revealed once results open');
    }
    if (event.resultsRevealed !== revealed) return null;
    const placeCount = await placeCountOf(tx, event.id);
    const next = revealed + 1;
    const place = placeCount - revealed;
    return {
      values:
        next >= placeCount
          ? { resultsRevealed: placeCount, status: 'finished' }
          : { resultsRevealed: next },
      kind: 'result_revealed',
      payload: { place, finished: next >= placeCount },
    };
  });
  if (before.status !== after.status && after.status === 'finished') {
    await finished(deps, after, club);
  }
  return state;
}

/**
 * POST /live-events/:id/share-results: a `results` post in the club (members or public,
 * as the audience): the first five, their names and works (a private work shows no image).
 * Written once; asking again gives the same post.
 */
export async function shareResults(
  deps: ResultsDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventShared> {
  const { event, club, actor: admin } = await managed(deps.db, actor, id);
  if (event.status !== 'finished') {
    throw new AppError(
      'LIVE_EVENT_RESULTS_NOT_READY',
      'Results are shared once every place is out',
    );
  }
  const shared = await deps.db.transaction(async (tx) => {
    const locked = await lockLiveEvent(tx, id);
    if (!locked) throw new AppError('NOT_FOUND', 'Live event not found');
    const [existing] = await tx
      .select({ slug: posts.slug })
      .from(posts)
      .where(and(eq(posts.liveEventId, id), eq(posts.type, 'results'), isNull(posts.deletedAt)));
    if (existing) return { postSlug: existing.slug, created: false };
    const winners = await tx
      .select({
        rank: liveEventSubmissions.rank,
        artworkId: liveEventSubmissions.artworkId,
        artworkTitle: artworks.title,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
      })
      .from(liveEventSubmissions)
      .innerJoin(profiles, eq(profiles.userId, liveEventSubmissions.userId))
      .innerJoin(artworks, eq(artworks.id, liveEventSubmissions.artworkId))
      .where(eq(liveEventSubmissions.eventId, id));
    const top = winners
      .filter((work) => work.rank !== null && work.rank <= LIVE_EVENT_TOP)
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    const content = postContentSchema.parse(
      resultsContent(
        top.map((work) => ({
          award: `${work.rank}.`,
          artistName: `${work.firstName} ${work.lastName}`.trim(),
          artworkTitle: work.artworkTitle,
          artworkId: work.artworkId,
        })),
      ),
    );
    const post = await insertPost(tx, {
      clubId: club.id,
      authorId: admin.userId,
      type: 'results',
      title: locked.title,
      slug: slugWithId(locked.title),
      excerpt: excerptOf(locked.description),
      coverKey: locked.coverKey,
      content,
      contentHtml: renderPostHtml(content, { imageAllowed: () => false }),
      visibility: postVisibility(locked.audience),
      status: 'published',
      publishedAt: now,
      liveEventId: locked.id,
      createdAt: now,
      updatedAt: now,
    });
    return { postSlug: post.slug, created: true };
  });
  if (shared.created) {
    notifyPost(deps.revalidator, club);
    notifyLiveEvent(deps.revalidator, club);
  }
  return { postSlug: shared.postSlug };
}
