import { LIVE_EVENT_TOP, postContentSchema, slugWithId, type LiveEventShared } from '@tuval/shared';
import { and, eq, isNull } from 'drizzle-orm';

import { artworks, liveEventSubmissions, posts, profiles } from '../../db/schema';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import { renderPostHtml } from '../../lib/post-html';
import type { Actor } from '../../lib/session';
import { findClubById } from '../clubs/repository';
import { excerptOf, resultsContent } from '../competitions/post-content';
import { notifyLiveResults } from '../notifications/notify';
import { insertPost } from '../posts/repository';
import { findLiveEventById, lockLiveEvent } from './repository';
import type { RunDeps } from './run';
import { managed, notifyLiveEvent, notifyPost, postVisibility } from './service';

export { workOutPlaces } from './places';

/**
 * The results (ROADMAP 11.5, 11.8; EVENTS.md §3.7). Ten seconds after the last work the
 * places are worked out from the votes once (`rankLiveWorks`) and kept on the works, and
 * the stage brings out the first five by itself, one at a time from the fifth up, then the
 * podium (run.ts); phones see only what the stage has shown. Then the event is finished:
 * the works carry their badge, everyone who sent a work is told, and the page becomes its
 * archive. The organiser may then share the results with the club.
 */

export interface ResultsDeps extends RunDeps {
  logger: Logger;
}

/**
 * The `live-event.finished` job, once the podium stands: badges, lists and the people.
 * Sent once, by the change that finished the event.
 */
export async function announceFinished(deps: ResultsDeps, eventId: string): Promise<void> {
  const event = await findLiveEventById(deps.db, eventId);
  if (event?.status !== 'finished') return;
  const club = await findClubById(deps.db, event.clubId);
  if (!club) return;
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
