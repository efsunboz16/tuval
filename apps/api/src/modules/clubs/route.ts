import { createRoute, z } from '@hono/zod-openapi';
import {
  addClubArtworkSchema,
  clubArtworkCandidatesSchema,
  clubArtworksPageSchema,
  clubArtworksQuerySchema,
  clubDetailSchema,
  clubMediaCompleteSchema,
  clubMediaUploadRequestSchema,
  clubMembersPageSchema,
  clubMembersQuerySchema,
  clubPostsPageSchema,
  clubCompetitionsQuerySchema,
  competitionsPageSchema,
  clubLiveEventsQuerySchema,
  createLiveEventSchema,
  liveEventsPageSchema,
  managedLiveEventSchema,
  managedLiveEventsSchema,
  createCompetitionSchema,
  managedCompetitionSchema,
  managedCompetitionsSchema,
  clubPostsQuerySchema,
  clubsPageSchema,
  clubInviteSchema,
  clubInvitesSchema,
  clubsQuerySchema,
  createClubInviteSchema,
  createClubPostSchema,
  createClubSchema,
  createJoinRequestSchema,
  errorBodySchema,
  joinOutcomeSchema,
  joinRequestsSchema,
  managedPostSchema,
  managedPostsSchema,
  mediaUploadTicketSchema,
  removeClubMemberQuerySchema,
  reviewJoinRequestSchema,
  transferOwnershipSchema,
  updateClubMemberSchema,
  updateClubSchema,
} from '@tuval/shared';
import type { Context, MiddlewareHandler } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import {
  addClubArtwork,
  listClubArtworkCandidates,
  listClubArtworks,
  removeClubArtwork,
} from '../club-artworks/service';
import {
  createCompetition,
  listClubCompetitions,
  listManagedCompetitions,
} from '../competitions/service';
import { createLiveEvent, listClubLiveEvents, listManagedLiveEvents } from '../live-events/service';
import { createClubInvite, listClubInvites, revokeClubInvite } from '../invites/service';
import {
  joinClub,
  listJoinRequests,
  removeClubMember,
  reviewJoinRequest,
  updateClubMember,
  withdrawJoinRequest,
} from '../members/service';
import { listClubPosts } from '../posts/service';
import { createClubPost, listManagedClubPosts } from '../posts/write';
import { completeClubUpload, createClubUploadUrl } from './media';
import {
  createClub,
  deleteClub,
  getClub,
  leaveClub,
  listClubMembers,
  listClubs,
  transferOwnership,
  updateClub,
  type ClubSettings,
} from './service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const slugParam = z.object({ slug: z.string().min(1).max(120) });
const notFound = json(errorBodySchema, 'No such club, or it is not visible to you');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});

const directoryRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Clubs'],
  summary: 'The club directory: active, public clubs by name; filter by text, city, school type',
  request: { query: clubsQuerySchema },
  responses: { 200: json(clubsPageSchema, 'A page of clubs'), 400: errorResponses[400] },
});

const createClubRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Clubs'],
  summary: 'Create a club; its creator becomes the owner (pending approval if required)',
  request: body(createClubSchema),
  responses: { 201: json(clubDetailSchema, 'The new club'), ...errorResponses },
});

const detailRoute = createRoute({
  method: 'get',
  path: '/{slug}',
  tags: ['Clubs'],
  summary: 'A club for its page, with the viewer’s role in it',
  request: { params: slugParam },
  responses: { 200: json(clubDetailSchema, 'Club'), 404: notFound },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{slug}',
  tags: ['Clubs'],
  summary: 'Change the club’s settings (admins and owner)',
  request: { params: slugParam, ...body(updateClubSchema) },
  responses: { 200: json(clubDetailSchema, 'Club'), 404: notFound, ...errorResponses },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{slug}',
  tags: ['Clubs'],
  summary: 'Delete the club (owner)',
  request: { params: slugParam },
  responses: { 204: { description: 'Deleted' }, 404: notFound, ...errorResponses },
});

const membersRoute = createRoute({
  method: 'get',
  path: '/{slug}/members',
  tags: ['Clubs'],
  summary: 'The club’s members, owner first (members and platform admins)',
  request: { params: slugParam, query: clubMembersQuerySchema },
  responses: {
    200: json(clubMembersPageSchema, 'A page of members'),
    404: notFound,
    ...errorResponses,
  },
});

const transferRoute = createRoute({
  method: 'post',
  path: '/{slug}/transfer-ownership',
  tags: ['Clubs'],
  summary: 'Hand the club to another active member; the owner stays on as an admin',
  request: { params: slugParam, ...body(transferOwnershipSchema) },
  responses: { 204: { description: 'Handed over' }, 404: notFound, ...errorResponses },
});

const leaveRoute = createRoute({
  method: 'post',
  path: '/{slug}/leave',
  tags: ['Clubs'],
  summary: 'Leave the club (the owner hands it over first)',
  request: { params: slugParam },
  responses: { 204: { description: 'Left' }, 404: notFound, ...errorResponses },
});

const postsRoute = createRoute({
  method: 'get',
  path: '/{slug}/posts',
  tags: ['Clubs'],
  summary: 'The club’s posts, pinned then newest; members also see members-only posts',
  request: { params: slugParam, query: clubPostsQuerySchema },
  responses: {
    200: json(clubPostsPageSchema, 'A page of posts'),
    400: errorResponses[400],
    404: notFound,
  },
});

const galleryRoute = createRoute({
  method: 'get',
  path: '/{slug}/artworks',
  tags: ['Clubs'],
  summary: 'The club’s gallery: its members’ own works, the latest additions first',
  request: { params: slugParam, query: clubArtworksQuerySchema },
  responses: {
    200: json(clubArtworksPageSchema, 'A page of works'),
    400: errorResponses[400],
    404: notFound,
  },
});

const galleryCandidatesRoute = createRoute({
  method: 'get',
  path: '/{slug}/artworks/candidates',
  tags: ['Clubs'],
  summary: 'The member’s own works that may go into the gallery, and which already have',
  request: { params: slugParam },
  responses: {
    200: json(clubArtworkCandidatesSchema, 'Own works'),
    404: notFound,
    ...errorResponses,
  },
});

const addGalleryRoute = createRoute({
  method: 'post',
  path: '/{slug}/artworks',
  tags: ['Clubs'],
  summary: 'Put one of your own finished, shown works into the gallery (members)',
  request: { params: slugParam, ...body(addClubArtworkSchema) },
  responses: {
    204: { description: 'In the gallery' },
    404: notFound,
    409: json(errorBodySchema, 'Too many works in this gallery'),
    ...errorResponses,
  },
});

const removeGalleryRoute = createRoute({
  method: 'delete',
  path: '/{slug}/artworks/{artworkId}',
  tags: ['Clubs'],
  summary: 'Take a work out of the gallery: your own, or anyone’s for admins and the owner',
  request: { params: slugParam.extend({ artworkId: z.uuid() }) },
  responses: { 204: { description: 'Taken out' }, 404: notFound, ...errorResponses },
});

const createPostRoute = createRoute({
  method: 'post',
  path: '/{slug}/posts',
  tags: ['Clubs'],
  summary: 'Start a post: a draft with its type and title (editors, admins, owner)',
  request: { params: slugParam, ...body(createClubPostSchema) },
  responses: { 201: json(managedPostSchema, 'The new draft'), 404: notFound, ...errorResponses },
});

const managePostsRoute = createRoute({
  method: 'get',
  path: '/{slug}/posts/manage',
  tags: ['Clubs'],
  summary: 'Every post of the club, drafts and scheduled too, last changed first (writers)',
  request: { params: slugParam },
  responses: { 200: json(managedPostsSchema, 'Posts'), 404: notFound, ...errorResponses },
});

const uploadUrlRoute = createRoute({
  method: 'post',
  path: '/{slug}/media/upload-url',
  tags: ['Clubs'],
  summary: 'Presigned PUT for the club’s logo or cover (JPEG, PNG or WebP, up to 10 MB)',
  request: { params: slugParam, ...body(clubMediaUploadRequestSchema) },
  responses: {
    200: json(mediaUploadTicketSchema, 'Upload ticket'),
    404: notFound,
    ...errorResponses,
  },
});

const completeUploadRoute = createRoute({
  method: 'post',
  path: '/{slug}/media/complete',
  tags: ['Clubs'],
  summary: 'Process a finished upload and set it as the club’s logo or cover',
  request: { params: slugParam, ...body(clubMediaCompleteSchema) },
  responses: { 200: json(clubDetailSchema, 'Club'), 404: notFound, ...errorResponses },
});

const invitesRoute = createRoute({
  method: 'get',
  path: '/{slug}/invites',
  tags: ['Clubs'],
  summary: 'The club’s invite links, newest first (admins and owner)',
  request: { params: slugParam },
  responses: { 200: json(clubInvitesSchema, 'Invite links'), 404: notFound, ...errorResponses },
});

const createInviteRoute = createRoute({
  method: 'post',
  path: '/{slug}/invites',
  tags: ['Clubs'],
  summary: 'Make an invite link: label, role it gives, how long it works, how many uses',
  request: { params: slugParam, ...body(createClubInviteSchema) },
  responses: { 201: json(clubInviteSchema, 'The new link'), 404: notFound, ...errorResponses },
});

const revokeInviteRoute = createRoute({
  method: 'delete',
  path: '/{slug}/invites/{id}',
  tags: ['Clubs'],
  summary: 'Revoke an invite link; it stops working at once',
  request: { params: slugParam.extend({ id: z.uuid() }) },
  responses: { 200: json(clubInviteSchema, 'The revoked link'), 404: notFound, ...errorResponses },
});

const joinRoute = createRoute({
  method: 'post',
  path: '/{slug}/join-requests',
  tags: ['Clubs'],
  summary: 'Join an open club at once, or ask to join a club that takes requests',
  request: { params: slugParam, ...body(createJoinRequestSchema) },
  responses: {
    201: json(joinOutcomeSchema, 'Joined, or the request waits'),
    404: notFound,
    ...errorResponses,
  },
});

const withdrawRoute = createRoute({
  method: 'delete',
  path: '/{slug}/join-requests/mine',
  tags: ['Clubs'],
  summary: 'Take back one’s own waiting request',
  request: { params: slugParam },
  responses: { 204: { description: 'Taken back' }, 404: notFound, ...errorResponses },
});

const joinRequestsRoute = createRoute({
  method: 'get',
  path: '/{slug}/join-requests',
  tags: ['Clubs'],
  summary: 'Waiting requests to join, oldest first (admins and owner)',
  request: { params: slugParam },
  responses: { 200: json(joinRequestsSchema, 'Requests'), 404: notFound, ...errorResponses },
});

const reviewRoute = createRoute({
  method: 'patch',
  path: '/{slug}/join-requests/{id}',
  tags: ['Clubs'],
  summary: 'Approve or reject a request to join',
  request: { params: slugParam.extend({ id: z.uuid() }), ...body(reviewJoinRequestSchema) },
  responses: { 204: { description: 'Answered' }, 404: notFound, ...errorResponses },
});

const memberParams = slugParam.extend({ userId: z.uuid() });

const updateMemberRoute = createRoute({
  method: 'patch',
  path: '/{slug}/members/{userId}',
  tags: ['Clubs'],
  summary: 'Change a member’s role (below one’s own; never the owner)',
  request: { params: memberParams, ...body(updateClubMemberSchema) },
  responses: { 204: { description: 'Changed' }, 404: notFound, ...errorResponses },
});

const removeMemberRoute = createRoute({
  method: 'delete',
  path: '/{slug}/members/{userId}',
  tags: ['Clubs'],
  summary: 'Remove a member; `?ban=true` keeps them out; on a banned person, lifts the ban',
  request: { params: memberParams, query: removeClubMemberQuerySchema },
  responses: { 204: { description: 'Done' }, 404: notFound, ...errorResponses },
});

const competitionsRoute = createRoute({
  method: 'get',
  path: '/{slug}/competitions',
  tags: ['Clubs'],
  summary: 'The club page’s competitions tab: published ones, the latest start first',
  request: { params: slugParam, query: clubCompetitionsQuerySchema },
  responses: {
    200: json(competitionsPageSchema, 'A page of competitions'),
    404: notFound,
    ...errorResponses,
  },
});

const manageCompetitionsRoute = createRoute({
  method: 'get',
  path: '/{slug}/competitions/manage',
  tags: ['Clubs'],
  summary: 'Every competition of the club, drafts too (admins and owner)',
  request: { params: slugParam },
  responses: {
    200: json(managedCompetitionsSchema, 'Competitions'),
    404: notFound,
    ...errorResponses,
  },
});

const createCompetitionRoute = createRoute({
  method: 'post',
  path: '/{slug}/competitions',
  tags: ['Clubs'],
  summary: 'Start a competition draft with its title (admins and owner)',
  request: { params: slugParam, ...body(createCompetitionSchema) },
  responses: {
    201: json(managedCompetitionSchema, 'The new draft'),
    404: notFound,
    ...errorResponses,
  },
});

const liveEventsRoute = createRoute({
  method: 'get',
  path: '/{slug}/live-events',
  tags: ['Clubs'],
  summary: 'The club page’s live events tab: upcoming or past; members-only ones for members',
  request: { params: slugParam, query: clubLiveEventsQuerySchema },
  responses: {
    200: json(liveEventsPageSchema, 'A page of live events'),
    404: notFound,
    ...errorResponses,
  },
});

const manageLiveEventsRoute = createRoute({
  method: 'get',
  path: '/{slug}/live-events/manage',
  tags: ['Clubs'],
  summary: 'Every live event of the club, drafts too (admins and owner)',
  request: { params: slugParam },
  responses: {
    200: json(managedLiveEventsSchema, 'Live events'),
    404: notFound,
    ...errorResponses,
  },
});

const createLiveEventRoute = createRoute({
  method: 'post',
  path: '/{slug}/live-events',
  tags: ['Clubs'],
  summary: 'Start a live event draft of a type, with its title (admins and owner)',
  request: { params: slugParam, ...body(createLiveEventSchema) },
  responses: {
    201: json(managedLiveEventSchema, 'The new draft'),
    404: notFound,
    ...errorResponses,
  },
});

export interface ClubRouteDeps {
  db: Db;
  storage: Storage;
  getSession: GetSession;
  revalidator: Revalidator;
  settings: ClubSettings;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** Reading is open to visitors; every other method needs a session. */
function writesNeedSession(getSession: GetSession): MiddlewareHandler<AppEnv> {
  const required = requireSession(getSession);
  return (c, next) => (c.req.method === 'GET' ? next() : required(c, next));
}

/** /api/v1/clubs */
export function createClubRoutes({
  db,
  storage,
  getSession,
  revalidator,
  settings,
}: ClubRouteDeps) {
  const router = createRouter();
  router.use(writesNeedSession(getSession));
  // ARCHITECTURE.md §11: every write is limited; making clubs more tightly.
  router.post('/', rateLimit({ limit: 5, windowMs: HOUR, key: byUser }));
  const writeLimit = rateLimit({ limit: 30, windowMs: MINUTE, key: byUser });
  router.on(['PATCH', 'DELETE'], ['/:slug', '/:slug/*'], writeLimit);
  // Upload URLs as for profile images; completing one goes through the write limit.
  router.post('/:slug/media/upload-url', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));
  router.post('/:slug/join-requests', rateLimit({ limit: 10, windowMs: HOUR, key: byUser }));
  router.post('/:slug/posts', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));
  router.post('/:slug/competitions', rateLimit({ limit: 20, windowMs: HOUR, key: byUser }));
  router.post('/:slug/live-events', rateLimit({ limit: 20, windowMs: HOUR, key: byUser }));
  router.post('/:slug/*', writeLimit);

  /** The signed-in viewer on routes open to visitors. */
  const viewer = (c: Context<AppEnv>) => getSession(c.req.raw.headers);

  return router
    .openapi(directoryRoute, async (c) => c.json(await listClubs(db, c.req.valid('query')), 200))
    .openapi(createClubRoute, async (c) =>
      c.json(await createClub(db, revalidator, settings, c.get('actor'), c.req.valid('json')), 201),
    )
    .openapi(detailRoute, async (c) =>
      c.json(await getClub(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(updateRoute, async (c) =>
      c.json(
        await updateClub(
          db,
          revalidator,
          c.get('actor'),
          c.req.valid('param').slug,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(deleteRoute, async (c) => {
      await deleteClub(db, revalidator, c.get('actor'), c.req.valid('param').slug);
      return c.body(null, 204);
    })
    .openapi(membersRoute, async (c) =>
      c.json(
        await listClubMembers(db, await viewer(c), c.req.valid('param').slug, c.req.valid('query')),
        200,
      ),
    )
    .openapi(transferRoute, async (c) => {
      await transferOwnership(
        db,
        revalidator,
        c.get('actor'),
        c.req.valid('param').slug,
        c.req.valid('json'),
      );
      return c.body(null, 204);
    })
    .openapi(leaveRoute, async (c) => {
      await leaveClub(db, revalidator, c.get('actor'), c.req.valid('param').slug);
      return c.body(null, 204);
    })
    .openapi(postsRoute, async (c) =>
      c.json(
        await listClubPosts(db, await viewer(c), c.req.valid('param').slug, c.req.valid('query')),
        200,
      ),
    )
    .openapi(galleryRoute, async (c) =>
      c.json(
        await listClubArtworks(
          db,
          storage,
          await viewer(c),
          c.req.valid('param').slug,
          c.req.valid('query'),
        ),
        200,
      ),
    )
    .openapi(galleryCandidatesRoute, async (c) =>
      c.json(
        await listClubArtworkCandidates(db, storage, await viewer(c), c.req.valid('param').slug),
        200,
      ),
    )
    .openapi(addGalleryRoute, async (c) => {
      await addClubArtwork(
        db,
        revalidator,
        c.get('actor'),
        c.req.valid('param').slug,
        c.req.valid('json'),
      );
      return c.body(null, 204);
    })
    .openapi(removeGalleryRoute, async (c) => {
      const { slug, artworkId } = c.req.valid('param');
      await removeClubArtwork(db, revalidator, c.get('actor'), slug, artworkId);
      return c.body(null, 204);
    })
    .openapi(createPostRoute, async (c) =>
      c.json(
        await createClubPost(
          db,
          storage,
          c.get('actor'),
          c.req.valid('param').slug,
          c.req.valid('json'),
        ),
        201,
      ),
    )
    .openapi(competitionsRoute, async (c) =>
      c.json(
        await listClubCompetitions(
          db,
          await viewer(c),
          c.req.valid('param').slug,
          c.req.valid('query'),
        ),
        200,
      ),
    )
    .openapi(manageCompetitionsRoute, async (c) =>
      c.json(await listManagedCompetitions(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(createCompetitionRoute, async (c) =>
      c.json(
        await createCompetition(db, c.get('actor'), c.req.valid('param').slug, c.req.valid('json')),
        201,
      ),
    )
    .openapi(liveEventsRoute, async (c) =>
      c.json(
        await listClubLiveEvents(
          db,
          await viewer(c),
          c.req.valid('param').slug,
          c.req.valid('query'),
        ),
        200,
      ),
    )
    .openapi(manageLiveEventsRoute, async (c) =>
      c.json(await listManagedLiveEvents(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(createLiveEventRoute, async (c) =>
      c.json(
        await createLiveEvent(db, c.get('actor'), c.req.valid('param').slug, c.req.valid('json')),
        201,
      ),
    )
    .openapi(managePostsRoute, async (c) =>
      c.json(await listManagedClubPosts(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(uploadUrlRoute, async (c) =>
      c.json(
        await createClubUploadUrl(
          db,
          storage,
          c.get('actor'),
          c.req.valid('param').slug,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(completeUploadRoute, async (c) =>
      c.json(
        await completeClubUpload(
          db,
          storage,
          revalidator,
          c.get('actor'),
          c.req.valid('param').slug,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(invitesRoute, async (c) =>
      c.json(await listClubInvites(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(createInviteRoute, async (c) =>
      c.json(
        await createClubInvite(db, c.get('actor'), c.req.valid('param').slug, c.req.valid('json')),
        201,
      ),
    )
    .openapi(revokeInviteRoute, async (c) => {
      const { slug, id } = c.req.valid('param');
      return c.json(await revokeClubInvite(db, c.get('actor'), slug, id), 200);
    })
    .openapi(joinRoute, async (c) =>
      c.json(
        await joinClub(
          db,
          revalidator,
          c.get('logger'),
          c.get('actor'),
          c.req.valid('param').slug,
          c.req.valid('json'),
        ),
        201,
      ),
    )
    .openapi(withdrawRoute, async (c) => {
      await withdrawJoinRequest(db, c.get('actor'), c.req.valid('param').slug);
      return c.body(null, 204);
    })
    .openapi(joinRequestsRoute, async (c) =>
      c.json(await listJoinRequests(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(reviewRoute, async (c) => {
      const { slug, id } = c.req.valid('param');
      await reviewJoinRequest(
        db,
        revalidator,
        c.get('logger'),
        c.get('actor'),
        slug,
        id,
        c.req.valid('json'),
      );
      return c.body(null, 204);
    })
    .openapi(updateMemberRoute, async (c) => {
      const { slug, userId } = c.req.valid('param');
      await updateClubMember(db, c.get('actor'), slug, userId, c.req.valid('json'));
      return c.body(null, 204);
    })
    .openapi(removeMemberRoute, async (c) => {
      const { slug, userId } = c.req.valid('param');
      const { ban } = c.req.valid('query');
      await removeClubMember(db, revalidator, c.get('actor'), slug, userId, ban);
      return c.body(null, 204);
    });
}
