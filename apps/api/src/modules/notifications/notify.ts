import type { NotificationPayload, NotificationType } from '@tuval/shared';
import { and, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { clubMembers, competitionEntries, liveEventSubmissions } from '../../db/schema';
import type { Logger } from '../../lib/logger';
import { findProfileByUserId } from '../profiles/repository';
import { insertNotifications, insertNotificationsFor } from './repository';

/**
 * Writing notifications (ROADMAP 6.8, ARCHITECTURE.md §5.8). Each producer is called after
 * the change it reports has been made; a failure here is logged and never undoes or fails
 * that change.
 */

interface ClubRef {
  id: string;
  slug: string;
  name: string;
}

async function safely(logger: Logger, type: NotificationType, write: () => Promise<unknown>) {
  try {
    await write();
  } catch (error) {
    logger.error({ err: error, type }, 'notification not written');
  }
}

function single<T extends NotificationType>(
  db: Db,
  userId: string,
  type: T,
  payload: NotificationPayload<T>,
) {
  return insertNotifications(db, [{ userId, type, payload }]);
}

/** A person as notifications name them, from their profile. */
async function personOf(db: Db, userId: string) {
  const profile = await findProfileByUserId(db, userId);
  if (!profile) return null;
  return {
    name: `${profile.firstName} ${profile.lastName}`.trim(),
    username: profile.username,
  };
}

const clubPart = (club: ClubRef) => ({ clubSlug: club.slug, clubName: club.name });

/** The club's active members, as a recipients subquery. */
const activeMembers = (clubId: string) =>
  and(eq(clubMembers.clubId, clubId), eq(clubMembers.status, 'active'));

/** `club.post_published`: the club's active members hear of a post out for the first time. */
export function notifyPostPublished(
  db: Db,
  logger: Logger,
  club: ClubRef,
  post: { slug: string; title: string; authorId: string | null },
) {
  return safely(logger, 'club.post_published', () =>
    insertNotificationsFor(
      db,
      sql`select ${clubMembers.userId} as user_id from ${clubMembers} where ${and(
        activeMembers(club.id),
        post.authorId ? ne(clubMembers.userId, post.authorId) : undefined,
      )}`,
      'club.post_published',
      { ...clubPart(club), postSlug: post.slug, postTitle: post.title },
    ),
  );
}

/** `club.join_requested`: the club's admins and owner have a request to answer. */
export function notifyJoinRequested(db: Db, logger: Logger, club: ClubRef, requesterId: string) {
  return safely(logger, 'club.join_requested', async () => {
    const person = await personOf(db, requesterId);
    if (!person) return;
    await insertNotificationsFor(
      db,
      sql`select ${clubMembers.userId} as user_id from ${clubMembers} where ${and(
        activeMembers(club.id),
        inArray(clubMembers.role, ['owner', 'admin']),
      )}`,
      'club.join_requested',
      { ...clubPart(club), ...person },
    );
  });
}

/** `invite.accepted`: the link's creator hears who joined with it. */
export function notifyInviteAccepted(
  db: Db,
  logger: Logger,
  club: ClubRef,
  inviterId: string | null,
  joinerId: string,
) {
  if (!inviterId || inviterId === joinerId) return Promise.resolve();
  return safely(logger, 'invite.accepted', async () => {
    const person = await personOf(db, joinerId);
    if (person) await single(db, inviterId, 'invite.accepted', { ...clubPart(club), ...person });
  });
}

/** `artwork.processed` / `artwork.failed`: the owner hears how their upload went. */
export function notifyArtworkProcessed(
  db: Db,
  logger: Logger,
  artwork: { ownerId: string; title: string; slug: string },
) {
  return safely(logger, 'artwork.processed', async () => {
    const owner = await personOf(db, artwork.ownerId);
    if (!owner) return;
    await single(db, artwork.ownerId, 'artwork.processed', {
      artworkTitle: artwork.title,
      artworkSlug: artwork.slug,
      username: owner.username,
    });
  });
}

export function notifyArtworkFailed(
  db: Db,
  logger: Logger,
  artwork: { ownerId: string; title: string },
) {
  return safely(logger, 'artwork.failed', () =>
    single(db, artwork.ownerId, 'artwork.failed', { artworkTitle: artwork.title }),
  );
}

interface CompetitionRef {
  id: string;
  slug: string;
  title: string;
}

/**
 * `competition.results`: every entrant hears the results are out; the placed hear their
 * award (their best one, when more than one work was placed).
 */
export function notifyResults(db: Db, logger: Logger, club: ClubRef, competition: CompetitionRef) {
  return safely(logger, 'competition.results', async () => {
    const entries = await db
      .select({
        userId: competitionEntries.userId,
        rank: competitionEntries.rank,
        award: competitionEntries.award,
      })
      .from(competitionEntries)
      .where(
        and(
          eq(competitionEntries.competitionId, competition.id),
          eq(competitionEntries.status, 'submitted'),
        ),
      );
    const best = new Map<string, { rank: number | null; award: string | null }>();
    for (const entry of entries) {
      const current = best.get(entry.userId);
      const better =
        !current || (entry.rank !== null && (current.rank === null || entry.rank < current.rank));
      if (better) best.set(entry.userId, { rank: entry.rank, award: entry.award });
    }
    await insertNotifications(
      db,
      [...best].map(([userId, placing]) => ({
        userId,
        type: 'competition.results' as const,
        payload: {
          ...clubPart(club),
          competitionSlug: competition.slug,
          competitionTitle: competition.title,
          award: placing.rank !== null ? placing.award : null,
        } satisfies NotificationPayload<'competition.results'>,
      })),
    );
  });
}

/**
 * `live_event.results` (ROADMAP 11.5): once every place is out on the stage, everyone who
 * sent a work hears the results are out; the first five hear their place.
 */
export function notifyLiveResults(
  db: Db,
  logger: Logger,
  club: ClubRef,
  event: { id: string; slug: string; title: string },
  top: number,
) {
  return safely(logger, 'live_event.results', async () => {
    const works = await db
      .select({ userId: liveEventSubmissions.userId, rank: liveEventSubmissions.rank })
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.eventId, event.id));
    await insertNotifications(
      db,
      works.map((work) => ({
        userId: work.userId,
        type: 'live_event.results' as const,
        payload: {
          ...clubPart(club),
          eventSlug: event.slug,
          eventTitle: event.title,
          rank: work.rank !== null && work.rank <= top ? work.rank : null,
        } satisfies NotificationPayload<'live_event.results'>,
      })),
    );
  });
}

/**
 * `competition.deadline_soon`: a day before the deadline, entrants are reminded; in a
 * members-only competition, the members who may still enter are invited to.
 */
export function notifyDeadlineSoon(
  db: Db,
  logger: Logger,
  club: ClubRef,
  competition: CompetitionRef & {
    deadline: Date;
    eligibility: 'club_members' | 'all_users';
    adminsCanEnter: boolean;
    judges: string[];
  },
) {
  const payload = (entered: boolean): NotificationPayload<'competition.deadline_soon'> => ({
    ...clubPart(club),
    competitionSlug: competition.slug,
    competitionTitle: competition.title,
    deadline: competition.deadline.toISOString(),
    entered,
  });
  const entrants = sql`select distinct ${competitionEntries.userId} as user_id
    from ${competitionEntries}
    where ${and(
      eq(competitionEntries.competitionId, competition.id),
      eq(competitionEntries.status, 'submitted'),
    )}`;
  return safely(logger, 'competition.deadline_soon', async () => {
    await insertNotificationsFor(db, entrants, 'competition.deadline_soon', payload(true));
    if (competition.eligibility !== 'club_members') return;
    await insertNotificationsFor(
      db,
      sql`select ${clubMembers.userId} as user_id from ${clubMembers} where ${and(
        activeMembers(club.id),
        competition.judges.length > 0
          ? notInArray(clubMembers.userId, competition.judges)
          : undefined,
        competition.adminsCanEnter ? undefined : notInArray(clubMembers.role, ['owner', 'admin']),
      )} and ${clubMembers.userId} not in (${entrants})`,
      'competition.deadline_soon',
      payload(false),
    );
  });
}

/** `report.resolved`: the reporter hears their report was looked at, and how it ended. */
export function notifyReportResolved(
  db: Db,
  logger: Logger,
  reporterId: string | null,
  outcome: 'resolved' | 'rejected',
) {
  if (!reporterId) return Promise.resolve();
  return safely(logger, 'report.resolved', () =>
    single(db, reporterId, 'report.resolved', { outcome }),
  );
}
