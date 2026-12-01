import {
  defaultLiveEventSettings,
  LIVE_EVENT_JOIN_CODE_LENGTH,
  LIVE_EVENT_JOINABLE,
  LIVE_EVENT_RUNNING,
  LIVE_EVENT_SCHEDULE_MAX_DAYS,
  LIVE_EVENTS_PAGE_SIZE,
  liveEventSettingsSchema,
  postContentSchema,
  slugWithId,
  splitParagraphs,
  type ClubLiveEventsQuery,
  type CreateLiveEventInput,
  type LiveEventAudience,
  type LiveEventDetail,
  type LiveEventJoinBlock,
  type LiveEventJoined,
  type LiveEventsPage,
  type LiveEventsQuery,
  type LiveEventSummary,
  type ManagedLiveEvent,
  type ManagedLiveEvents,
  type PostVisibility,
  type UpdateLiveEventInput,
} from '@tuval/shared';
import { randomInt } from 'node:crypto';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import { assertCan, can, type ClubResource, type LiveEventResource } from '../../lib/permissions';
import { uniqueViolation } from '../../lib/pg-errors';
import { renderPostHtml } from '../../lib/post-html';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { findClubById, findMembership, type Club } from '../clubs/repository';
import { clubFor, listed, visibleClub } from '../clubs/service';
import { announcementContent, excerptOf } from '../competitions/post-content';
import { notifyPostPublished } from '../notifications/notify';
import { insertPost, updatePostById } from '../posts/repository';
import {
  appendLog,
  countParticipants,
  findLiveEventById,
  findLiveEventByJoinCode,
  findLiveEventBySlug,
  findLiveEventPosts,
  findParticipant,
  insertLiveEvent,
  listClubLiveEventsForManaging,
  listClubLiveEventsPage,
  listListedLiveEvents,
  listParticipants,
  lockLiveEvent,
  markParticipantLeft,
  signalLiveEvent,
  updateLiveEventById,
  updateLiveEventIfUnchanged,
  upsertParticipant,
  type LiveEvent,
  type LiveEventWithClub,
  type NewLiveEvent,
} from './repository';

/**
 * Live events (ROADMAP 11.1, docs/EVENTS.md). The club's admins and owner run them
 * (`club.live_event.manage`): a draft through the wizard, publishing (which writes an
 * `event` post that follows the event, as a competition's announcement does), opening
 * the lobby with a join code, cancelling. People see one by its audience
 * (`live_event.view`) and join it (`live_event.join`) up to its capacity; every step
 * goes to `live_event_log`. Every change people watch live is signalled to the channel
 * (`signalLiveEvent`, 11.2); the running phases are in `run.ts`.
 */

const SLUG_ATTEMPTS = 5;
const CODE_ATTEMPTS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

// ── Finding an event ───────────────────────────────────────────────────────────────────

export interface Found {
  event: LiveEvent;
  club: Club;
  clubResource: ClubResource;
  resource: LiveEventResource;
  /** The actor runs the event. */
  manages: boolean;
}

const notFound = () => new AppError('NOT_FOUND', 'Live event not found');

/** The event and its club, as this actor sees them; 404 for what they may not see. */
export async function eventFor(
  db: Db,
  actor: Actor | null,
  event: LiveEvent | undefined,
): Promise<Found> {
  const club = event ? await findClubById(db, event.clubId) : undefined;
  if (!event || !club) throw notFound();
  const membership = actor ? await findMembership(db, club.id, actor.userId) : undefined;
  const clubResource: ClubResource = {
    type: 'club',
    status: club.status,
    visibility: club.visibility,
    deleted: club.deletedAt !== null,
    viewerRole: membership?.status === 'active' ? membership.role : null,
  };
  const { type: _type, ...facts } = clubResource;
  const resource: LiveEventResource = {
    type: 'live_event',
    club: facts,
    audience: event.audience,
    viewerBanned: membership?.status === 'banned',
  };
  const manages = actor !== null && can(actor, 'club.live_event.manage', clubResource);
  if (!manages && (event.status === 'draft' || !can(actor, 'live_event.view', resource))) {
    throw notFound();
  }
  return { event, club, clubResource, resource, manages };
}

/** For the club's admins and owner: the event, after checking they run it. */
export async function managed(db: Db, actor: Actor | null, id: string) {
  const found = await eventFor(db, actor, await findLiveEventById(db, id));
  assertCan(actor, 'club.live_event.manage', found.clubResource);
  return { ...found, actor };
}

// ── Shapes ─────────────────────────────────────────────────────────────────────────────

function toSummary(event: LiveEvent, club: Club, participantCount: number): LiveEventSummary {
  return {
    id: event.id,
    slug: event.slug,
    type: event.type,
    title: event.title,
    coverUrl: publicAssetUrl(event.coverKey),
    club: { slug: club.slug, name: club.name, logoUrl: publicAssetUrl(club.logoKey) },
    status: event.status,
    scheduledAt: event.scheduledAt?.toISOString() ?? null,
    location: event.location,
    audience: event.audience,
    capacity: event.capacity,
    participantCount,
  };
}

async function toSummaries(db: Db, rows: LiveEventWithClub[]): Promise<LiveEventSummary[]> {
  const counts = await countParticipants(
    db,
    rows.map((row) => row.event.id),
  );
  return rows.map(({ event, club }) => toSummary(event, club, counts.get(event.id) ?? 0));
}

async function postSlugOf(db: Db, eventId: string): Promise<string | null> {
  const [post] = await findLiveEventPosts(db, [eventId]);
  return post?.status === 'published' ? post.slug : null;
}

export async function toManaged(db: Db, event: LiveEvent, club: Club): Promise<ManagedLiveEvent> {
  const participants = await listParticipants(db, event.id);
  return {
    ...toSummary(event, club, participants.length),
    description: event.description.join('\n\n'),
    settings: event.settings,
    joinCode: event.status === 'lobby' ? event.joinCode : null,
    participants: participants.map((person) => ({
      userId: person.userId,
      username: person.username,
      firstName: person.firstName,
      lastName: person.lastName,
      joinedAt: person.joinedAt.toISOString(),
    })),
    postSlug: await postSlugOf(db, event.id),
    updatedAt: event.updatedAt.toISOString(),
  };
}

export function notifyLiveEvent(revalidator: Revalidator, club: Club) {
  revalidator.notify({ type: 'live_event', clubSlug: club.slug, listed: listed(club) });
}

export function notifyPost(revalidator: Revalidator, club: Club) {
  revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: listed(club) });
}

// ── Reading ────────────────────────────────────────────────────────────────────────────

function page<T>(items: T[], pageNumber: number, total: number) {
  return { items, page: pageNumber, pageCount: Math.ceil(total / LIVE_EVENTS_PAGE_SIZE) };
}

/** GET /live-events: events for all users, of listed clubs. */
export async function listLiveEvents(db: Db, query: LiveEventsQuery): Promise<LiveEventsPage> {
  const offset = (query.page - 1) * LIVE_EVENTS_PAGE_SIZE;
  const { rows, total } = await listListedLiveEvents(
    db,
    query.state,
    offset,
    LIVE_EVENTS_PAGE_SIZE,
  );
  return page(await toSummaries(db, rows), query.page, total);
}

/** GET /clubs/:slug/live-events: the club's tab; members-only events for its members. */
export async function listClubLiveEvents(
  db: Db,
  actor: Actor | null,
  slug: string,
  query: ClubLiveEventsQuery,
): Promise<LiveEventsPage> {
  const { club, resource } = await visibleClub(db, actor, slug);
  const insider = resource.viewerRole !== null || actor?.platformRole === 'admin';
  const audiences: LiveEventAudience[] = insider ? ['club_members', 'all_users'] : ['all_users'];
  const offset = (query.page - 1) * LIVE_EVENTS_PAGE_SIZE;
  const { rows, total } = await listClubLiveEventsPage(
    db,
    club,
    audiences,
    query.state,
    offset,
    LIVE_EVENTS_PAGE_SIZE,
  );
  return page(await toSummaries(db, rows), query.page, total);
}

/** Why this viewer may not join now; null when they may (or already did). */
function joinBlock(
  actor: Actor | null,
  found: Found,
  joined: boolean,
  participantCount: number,
): LiveEventJoinBlock | null {
  if (joined) return null;
  if (!LIVE_EVENT_JOINABLE.includes(found.event.status)) return 'closed';
  if (!actor) return 'sign_in';
  if (!can(actor, 'live_event.join', found.resource)) return 'not_eligible';
  if (participantCount >= found.event.capacity) return 'full';
  return null;
}

/** GET /live-events/:slug */
export async function getLiveEvent(
  db: Db,
  actor: Actor | null,
  slug: string,
): Promise<LiveEventDetail> {
  const found = await eventFor(db, actor, await findLiveEventBySlug(db, slug));
  const { event, club } = found;
  const counts = await countParticipants(db, [event.id]);
  const participantCount = counts.get(event.id) ?? 0;
  const participant = actor ? await findParticipant(db, event.id, actor.userId) : undefined;
  const joined = participant?.status === 'joined';
  const blockedBy = joinBlock(actor, found, joined, participantCount);
  return {
    ...toSummary(event, club, participantCount),
    description: event.description,
    settings: event.settings,
    postSlug: await postSlugOf(db, event.id),
    viewer: {
      joined,
      canJoin: !joined && blockedBy === null,
      blockedBy,
      manages: found.manages,
    },
    // The archive is added by `getLiveEventPage` (archive.ts).
    results: null,
  };
}

// ── Running one ────────────────────────────────────────────────────────────────────────

/** POST /clubs/:slug/live-events: a draft of a type, with its title and default settings. */
export async function createLiveEvent(
  db: Db,
  actor: Actor | null,
  slug: string,
  input: CreateLiveEventInput,
  now = new Date(),
): Promise<ManagedLiveEvent> {
  const { club, actor: admin } = await clubFor(db, actor, slug, 'club.live_event.manage');
  for (let attempt = 1; ; attempt += 1) {
    try {
      const event = await insertLiveEvent(db, {
        clubId: club.id,
        type: input.type,
        title: input.title,
        slug: slugWithId(input.title),
        settings: defaultLiveEventSettings(input.type),
        createdBy: admin.userId,
        createdAt: now,
        updatedAt: now,
      });
      await appendLog(db, { eventId: event.id, at: now, actorId: admin.userId, kind: 'created' });
      return await toManaged(db, event, club);
    } catch (error) {
      if (uniqueViolation(error) === 'live_events_slug_unique' && attempt < SLUG_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
}

/** GET /clubs/:slug/live-events/manage */
export async function listManagedLiveEvents(
  db: Db,
  actor: Actor | null,
  slug: string,
): Promise<ManagedLiveEvents> {
  const { club } = await clubFor(db, actor, slug, 'club.live_event.manage');
  const rows = await listClubLiveEventsForManaging(db, club.id);
  return { items: await Promise.all(rows.map((row) => toManaged(db, row, club))) };
}

/** GET /live-events/:id/manage */
export async function getManagedLiveEvent(
  db: Db,
  actor: Actor | null,
  id: string,
): Promise<ManagedLiveEvent> {
  const { event, club } = await managed(db, actor, id);
  return toManaged(db, event, club);
}

function locked(field: string): never {
  throw new AppError('LIVE_EVENT_LOCKED', 'This cannot change now', { field });
}

/**
 * What may change when (EVENTS.md §3): a draft, anything; once out and until it runs, all
 * but the type and the audience (people joined on its terms), the capacity never below
 * those in; running, finished or cancelled, nothing here.
 */
function assertChangeable(
  event: LiveEvent,
  values: Partial<NewLiveEvent>,
  participantCount: number,
): void {
  const changed = Object.keys(values);
  if (changed.length === 0) return;
  if (
    LIVE_EVENT_RUNNING.includes(event.status) ||
    event.status === 'finished' ||
    event.status === 'cancelled'
  ) {
    locked(changed[0] ?? 'event');
  }
  if (values.settings && values.settings.type !== event.type) locked('settings');
  if (event.status === 'draft') return;
  if (values.audience !== undefined && values.audience !== event.audience) locked('audience');
  if (values.capacity !== undefined && values.capacity < participantCount) locked('capacity');
}

function assertSchedule(scheduledAt: Date | null | undefined, now: Date): void {
  if (!scheduledAt) return;
  if (scheduledAt.getTime() - now.getTime() > LIVE_EVENT_SCHEDULE_MAX_DAYS * DAY_MS) {
    throw new AppError('VALIDATION_ERROR', 'An event is scheduled at most a year ahead', {
      field: 'scheduledAt',
    });
  }
}

export const postVisibility = (audience: LiveEventAudience): PostVisibility =>
  audience === 'all_users' ? 'public' : 'members';

function postFields(event: LiveEvent) {
  const content = postContentSchema.parse(announcementContent(event.description, []));
  return {
    title: event.title,
    excerpt: excerptOf(event.description),
    coverKey: event.coverKey,
    content,
    contentHtml: renderPostHtml(content, { imageAllowed: () => false }),
    visibility: postVisibility(event.audience),
    eventStartsAt: event.scheduledAt,
    eventLocation: event.location,
  };
}

/** The event post follows the event's title, text, cover, time, place and audience. */
export async function syncEventPost(db: Db, event: LiveEvent, now: Date): Promise<void> {
  const [post] = await findLiveEventPosts(db, [event.id]);
  if (!post) return;
  await updatePostById(db, post.id, { ...postFields(event), updatedAt: now });
}

function conflict(): never {
  throw new AppError('CONFLICT', 'Someone else saved this event meanwhile; load it again');
}

/** PATCH /live-events/:id: a step of the wizard, or a change after publishing. */
export async function updateLiveEvent(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  input: UpdateLiveEventInput,
  now = new Date(),
): Promise<ManagedLiveEvent> {
  const { event, club, actor: admin } = await managed(db, actor, id);

  const values: Partial<NewLiveEvent> = {};
  if (input.title !== undefined) values.title = input.title;
  if (input.description !== undefined) values.description = splitParagraphs(input.description);
  if (input.location !== undefined) values.location = input.location || null;
  if (input.audience !== undefined) values.audience = input.audience;
  if (input.capacity !== undefined) values.capacity = input.capacity;
  if (input.scheduledAt !== undefined) {
    values.scheduledAt = input.scheduledAt === null ? null : new Date(input.scheduledAt);
  }
  if (input.settings !== undefined) values.settings = input.settings;
  if (input.cover === null) values.coverKey = null;

  const counts = await countParticipants(db, [event.id]);
  assertChangeable(event, values, counts.get(event.id) ?? 0);
  assertSchedule(values.scheduledAt, now);
  if (event.status !== 'draft' && values.scheduledAt === null) locked('scheduledAt');

  // The address follows the title until the event goes out.
  const renames =
    event.status === 'draft' && values.title !== undefined && values.title !== event.title;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const updated = await updateLiveEventIfUnchanged(
        db,
        event.id,
        new Date(input.expectedUpdatedAt),
        {
          ...values,
          ...(renames && values.title ? { slug: slugWithId(values.title) } : {}),
          updatedAt: now,
        },
      );
      if (!updated) conflict();
      if (event.coverKey && updated.coverKey !== event.coverKey) {
        await storage.delete('public', event.coverKey);
      }
      if (event.status !== 'draft') {
        await appendLog(db, {
          eventId: event.id,
          at: now,
          actorId: admin.userId,
          kind: 'edited',
          payload: { fields: Object.keys(values) },
        });
        await syncEventPost(db, updated, now);
        await signalLiveEvent(db, event.id);
        notifyLiveEvent(revalidator, club);
        notifyPost(revalidator, club);
      }
      return await toManaged(db, updated, club);
    } catch (error) {
      if (uniqueViolation(error) === 'live_events_slug_unique' && attempt < SLUG_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
}

/** DELETE /live-events/:id: only a draft goes; a published one is cancelled. */
export async function deleteLiveEvent(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<void> {
  const { event } = await managed(db, actor, id);
  if (event.status !== 'draft') {
    throw new AppError('LIVE_EVENT_LOCKED', 'A published event is cancelled, not deleted');
  }
  await updateLiveEventById(db, event.id, { deletedAt: now, updatedAt: now });
  if (event.coverKey) await storage.delete('public', event.coverKey);
}

/** What participants need before it goes out. */
function assertComplete(event: LiveEvent, now: Date): void {
  const missing: string[] = [];
  if (event.title.trim() === '') missing.push('title');
  if (!event.scheduledAt) missing.push('scheduledAt');
  if (!liveEventSettingsSchema.safeParse(event.settings).success) missing.push('settings');
  if (missing.length > 0) {
    throw new AppError('LIVE_EVENT_INCOMPLETE', 'The event needs more before it goes out', {
      missing,
    });
  }
  if (event.scheduledAt && event.scheduledAt <= now) {
    throw new AppError('VALIDATION_ERROR', 'The event has to be ahead', { field: 'scheduledAt' });
  }
}

/**
 * POST /live-events/:id/publish: out now, with its `event` post (members or public, as
 * the audience), in one transaction. Publishing again changes nothing.
 */
export async function publishLiveEvent(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<ManagedLiveEvent> {
  const { event, club, actor: admin } = await managed(db, actor, id);
  if (event.status !== 'draft') return toManaged(db, event, club);
  assertComplete(event, now);

  const published = await db.transaction(async (tx) => {
    const lockedRow = await lockLiveEvent(tx, event.id);
    if (lockedRow?.status !== 'draft') return lockedRow && { event: lockedRow, post: null };
    const updated = await updateLiveEventById(tx, event.id, {
      status: 'published',
      publishedAt: now,
      updatedAt: now,
    });
    if (!updated) return undefined;
    const post = await insertPost(tx, {
      clubId: club.id,
      authorId: admin.userId,
      type: 'event',
      slug: slugWithId(updated.title),
      ...postFields(updated),
      status: 'published',
      publishedAt: now,
      liveEventId: updated.id,
      createdAt: now,
      updatedAt: now,
    });
    await appendLog(tx, { eventId: event.id, at: now, actorId: admin.userId, kind: 'published' });
    await signalLiveEvent(tx, event.id);
    return { event: updated, post };
  });
  if (!published) throw notFound();
  notifyLiveEvent(revalidator, club);
  notifyPost(revalidator, club);
  // The announcement reaches the members like any club post (only by this publish).
  if (published.post && club.status === 'active') {
    await notifyPostPublished(db, logger, club, published.post);
  }
  return toManaged(db, published.event, club);
}

function newJoinCode(): string {
  return String(randomInt(0, 10 ** LIVE_EVENT_JOIN_CODE_LENGTH)).padStart(
    LIVE_EVENT_JOIN_CODE_LENGTH,
    '0',
  );
}

/**
 * POST /live-events/:id/open-lobby: the stage shows a QR code and a six-digit code to
 * join with. Opening it again changes nothing.
 */
export async function openLobby(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<ManagedLiveEvent> {
  const { event, club, actor: admin } = await managed(db, actor, id);
  if (event.status === 'lobby') return toManaged(db, event, club);
  if (event.status !== 'published') {
    throw new AppError('LIVE_EVENT_LOCKED', 'Only a published event opens its lobby');
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      const opened = await db.transaction(async (tx) => {
        const lockedRow = await lockLiveEvent(tx, event.id);
        if (lockedRow?.status !== 'published') return lockedRow;
        const updated = await updateLiveEventById(tx, event.id, {
          status: 'lobby',
          joinCode: newJoinCode(),
          lobbyOpenedAt: now,
          updatedAt: now,
        });
        await appendLog(tx, {
          eventId: event.id,
          at: now,
          actorId: admin.userId,
          kind: 'lobby_opened',
        });
        await signalLiveEvent(tx, event.id);
        return updated;
      });
      if (!opened) throw notFound();
      notifyLiveEvent(revalidator, club);
      return await toManaged(db, opened, club);
    } catch (error) {
      if (uniqueViolation(error) === 'live_events_join_code_idx' && attempt < CODE_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
}

/**
 * POST /live-events/:id/cancel: stops an event before it is over; its post leaves the
 * magazine and the club page. Those who joined stay as a record.
 */
export async function cancelLiveEvent(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<ManagedLiveEvent> {
  const { event, club, actor: admin } = await managed(db, actor, id);
  if (event.status === 'cancelled') return toManaged(db, event, club);
  if (event.status === 'draft' || event.status === 'finished') {
    throw new AppError('LIVE_EVENT_LOCKED', 'Only a published event is cancelled');
  }
  const cancelled = await db.transaction(async (tx) => {
    const updated = await updateLiveEventById(tx, event.id, {
      status: 'cancelled',
      cancelledAt: now,
      joinCode: null,
      updatedAt: now,
    });
    for (const post of await findLiveEventPosts(tx, [event.id])) {
      await updatePostById(tx, post.id, { status: 'archived', updatedAt: now });
    }
    await appendLog(tx, { eventId: event.id, at: now, actorId: admin.userId, kind: 'cancelled' });
    await signalLiveEvent(tx, event.id);
    return updated;
  });
  if (!cancelled) throw notFound();
  notifyLiveEvent(revalidator, club);
  notifyPost(revalidator, club);
  return toManaged(db, cancelled, club);
}

// ── Joining ────────────────────────────────────────────────────────────────────────────

/**
 * Joins under the event's lock, so the last place goes to one person only (EVENTS.md
 * §5): the count and the insert happen while no one else can join this event. Joining
 * again changes nothing.
 */
async function join(db: Db, actor: Actor, found: Found, now: Date): Promise<LiveEventJoined> {
  assertCan(actor, 'live_event.join', found.resource);
  const count = await db.transaction(async (tx) => {
    const lockedRow = await lockLiveEvent(tx, found.event.id);
    if (!lockedRow) throw notFound();
    if (!LIVE_EVENT_JOINABLE.includes(lockedRow.status)) {
      throw new AppError('LIVE_EVENT_CLOSED', 'Joining is closed');
    }
    const current = (await countParticipants(tx, [lockedRow.id])).get(lockedRow.id) ?? 0;
    const existing = await findParticipant(tx, lockedRow.id, actor.userId);
    if (existing?.status === 'joined') return current;
    if (current >= lockedRow.capacity) {
      throw new AppError('LIVE_EVENT_FULL', 'The event is full', {
        capacity: lockedRow.capacity,
      });
    }
    await upsertParticipant(tx, lockedRow.id, actor.userId, now);
    await appendLog(tx, { eventId: lockedRow.id, at: now, actorId: actor.userId, kind: 'joined' });
    await signalLiveEvent(tx, lockedRow.id);
    return current + 1;
  });
  return { slug: found.event.slug, participantCount: count };
}

/** POST /live-events/:id/join */
export async function joinLiveEvent(
  db: Db,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventJoined> {
  const found = await eventFor(db, actor, await findLiveEventById(db, id));
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  return join(db, actor, found, now);
}

/**
 * POST /live-events/join-by-code: the code on the stage. The code stands in for finding
 * the event, not for the right to join: the audience still decides.
 */
export async function joinLiveEventByCode(
  db: Db,
  actor: Actor | null,
  code: string,
  now = new Date(),
): Promise<LiveEventJoined> {
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  const event = await findLiveEventByJoinCode(db, code);
  if (!event) throw new AppError('LIVE_EVENT_CODE_INVALID', 'No open lobby has this code');
  let found: Found;
  try {
    found = await eventFor(db, actor, event);
  } catch {
    throw new AppError('LIVE_EVENT_CODE_INVALID', 'No open lobby has this code');
  }
  return join(db, actor, found, now);
}

/** POST /live-events/:id/leave: until the drawing starts. Leaving again changes nothing. */
export async function leaveLiveEvent(
  db: Db,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventJoined> {
  const found = await eventFor(db, actor, await findLiveEventById(db, id));
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  const count = await db.transaction(async (tx) => {
    const lockedRow = await lockLiveEvent(tx, found.event.id);
    if (!lockedRow) throw notFound();
    if (!LIVE_EVENT_JOINABLE.includes(lockedRow.status)) {
      throw new AppError('LIVE_EVENT_CLOSED', 'Leaving is closed');
    }
    if (await markParticipantLeft(tx, lockedRow.id, actor.userId, now)) {
      await appendLog(tx, { eventId: lockedRow.id, at: now, actorId: actor.userId, kind: 'left' });
      await signalLiveEvent(tx, lockedRow.id);
    }
    return (await countParticipants(tx, [lockedRow.id])).get(lockedRow.id) ?? 0;
  });
  return { slug: found.event.slug, participantCount: count };
}
