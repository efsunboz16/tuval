import { createRoute, z } from '@hono/zod-openapi';
import {
  castLiveEventVoteSchema,
  completeLiveEventSubmissionSchema,
  createLiveEventSubmissionSchema,
  errorBodySchema,
  extendLiveDrawingSchema,
  joinLiveEventByCodeSchema,
  liveEventDetailSchema,
  liveEventSharedSchema,
  liveEventJoinedSchema,
  liveEventMediaCompleteSchema,
  liveEventMediaUploadRequestSchema,
  liveEventsPageSchema,
  liveEventsQuerySchema,
  liveEventStateSchema,
  liveEventSubmissionSchema,
  liveEventSubmissionTicketSchema,
  liveEventVoteSchema,
  managedLiveEventSchema,
  mediaUploadTicketSchema,
  revealLiveResultSchema,
  skipLiveSlideSchema,
  updateLiveEventSchema,
} from '@tuval/shared';
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';

import type { Db } from '../../db/client';
import type { JobQueue } from '../../lib/jobs';
import type { Logger } from '../../lib/logger';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import type { LiveChannel } from './channel';
import { completeLiveEventUpload, createLiveEventUploadUrl } from './media';
import { closeSubmissions, endDrawing, extendDrawing, startDrawing } from './run';
import { getLiveEventPage } from './archive';
import { openResults, revealResult, shareResults } from './results';
import { completeSubmission, createSubmission } from './submissions';
import {
  castVote,
  hideSubmission,
  pauseVoting,
  resumeVoting,
  skipSlide,
  startVoting,
} from './voting';
import {
  cancelLiveEvent,
  deleteLiveEvent,
  getManagedLiveEvent,
  joinLiveEvent,
  joinLiveEventByCode,
  leaveLiveEvent,
  listLiveEvents,
  openLobby,
  publishLiveEvent,
  updateLiveEvent,
} from './service';
import { getLiveEventState, liveStateFor, liveViewer, type LoadedLiveState } from './state';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const TAG = 'Live events';
const idParam = z.object({ id: z.uuid() });
const notFound = json(errorBodySchema, 'No such live event, or it is not visible to you');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});
const managed = {
  200: json(managedLiveEventSchema, 'Live event'),
  404: notFound,
  ...errorResponses,
};
const running = {
  200: json(liveEventStateSchema, 'The event as it now is'),
  404: notFound,
  ...errorResponses,
};
const joined = {
  200: json(liveEventJoinedSchema, 'Where the person now is'),
  404: notFound,
  ...errorResponses,
};

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: [TAG],
  summary: 'Live events for all users, of listed clubs: upcoming and running, or past',
  request: { query: liveEventsQuerySchema },
  responses: {
    200: json(liveEventsPageSchema, 'A page of live events'),
    400: errorResponses[400],
  },
});

const detailRoute = createRoute({
  method: 'get',
  path: '/{slug}',
  tags: [TAG],
  summary: 'A live event for its page, with whether the viewer may join',
  request: { params: z.object({ slug: z.string().min(1).max(200) }) },
  responses: { 200: json(liveEventDetailSchema, 'Live event'), 404: notFound },
});

const manageRoute = createRoute({
  method: 'get',
  path: '/{id}/manage',
  tags: [TAG],
  summary: 'A live event in any state, for its wizard and lobby (the club’s admins)',
  request: { params: idParam },
  responses: managed,
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: [TAG],
  summary: 'Change the event; once out, the audience is fixed (LIVE_EVENT_LOCKED)',
  request: { params: idParam, ...body(updateLiveEventSchema) },
  responses: managed,
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: [TAG],
  summary: 'Delete a draft (a published event is cancelled instead)',
  request: { params: idParam },
  responses: { 204: { description: 'Deleted' }, 404: notFound, ...errorResponses },
});

const publishRoute = createRoute({
  method: 'post',
  path: '/{id}/publish',
  tags: [TAG],
  summary: 'Put the event out, with its event post for the club page and the magazine',
  request: { params: idParam },
  responses: managed,
});

const openLobbyRoute = createRoute({
  method: 'post',
  path: '/{id}/open-lobby',
  tags: [TAG],
  summary: 'Open the lobby: a six-digit join code for the stage',
  request: { params: idParam },
  responses: managed,
});

const cancelRoute = createRoute({
  method: 'post',
  path: '/{id}/cancel',
  tags: [TAG],
  summary: 'Cancel the event; its post leaves the magazine and the club page',
  request: { params: idParam },
  responses: managed,
});

const joinRoute = createRoute({
  method: 'post',
  path: '/{id}/join',
  tags: [TAG],
  summary: 'Join, while it takes people and has room (LIVE_EVENT_FULL, LIVE_EVENT_CLOSED)',
  request: { params: idParam },
  responses: joined,
});

const joinByCodeRoute = createRoute({
  method: 'post',
  path: '/join-by-code',
  tags: [TAG],
  summary: 'Join with the code on the stage (LIVE_EVENT_CODE_INVALID)',
  request: body(joinLiveEventByCodeSchema),
  responses: joined,
});

const leaveRoute = createRoute({
  method: 'post',
  path: '/{id}/leave',
  tags: [TAG],
  summary: 'Leave, until the drawing starts',
  request: { params: idParam },
  responses: joined,
});

const uploadUrlRoute = createRoute({
  method: 'post',
  path: '/{id}/media/upload-url',
  tags: [TAG],
  summary: 'Presigned PUT for the event’s cover (up to 10 MB)',
  request: { params: idParam, ...body(liveEventMediaUploadRequestSchema) },
  responses: {
    200: json(mediaUploadTicketSchema, 'Upload ticket'),
    404: notFound,
    ...errorResponses,
  },
});

const completeUploadRoute = createRoute({
  method: 'post',
  path: '/{id}/media/complete',
  tags: [TAG],
  summary: 'Process a finished upload and set it as the cover',
  request: { params: idParam, ...body(liveEventMediaCompleteSchema) },
  responses: managed,
});

const streamRoute = createRoute({
  method: 'get',
  path: '/{id}/stream',
  tags: [TAG],
  summary: 'The live channel (SSE): the whole state now and on every change',
  description:
    'Each message is a `LiveEventState` with the server clock and its `revision` as the id. ' +
    'A comment line keeps the connection open every 15 s; `retry` asks for reconnecting ' +
    'after 1 s. When this cannot open, poll `/state` every 2 s.',
  request: { params: idParam },
  responses: {
    200: {
      description: 'Server-sent events',
      content: { 'text/event-stream': { schema: liveEventStateSchema } },
    },
    404: notFound,
  },
});

const stateRoute = createRoute({
  method: 'get',
  path: '/{id}/state',
  tags: [TAG],
  summary: 'The live channel’s message, for polling when the stream cannot open',
  request: { params: idParam },
  responses: { 200: json(liveEventStateSchema, 'The event as it now is'), 404: notFound },
});

const startDrawingRoute = createRoute({
  method: 'post',
  path: '/{id}/start-drawing',
  tags: [TAG],
  summary: 'Start the drawing from the lobby: the countdown starts for everyone',
  request: { params: idParam },
  responses: running,
});

const extendDrawingRoute = createRoute({
  method: 'post',
  path: '/{id}/extend-drawing',
  tags: [TAG],
  summary: 'Add minutes to a running drawing; the grace for photos moves along',
  request: { params: idParam, ...body(extendLiveDrawingSchema) },
  responses: running,
});

const endDrawingRoute = createRoute({
  method: 'post',
  path: '/{id}/end-drawing',
  tags: [TAG],
  summary: 'End the drawing now; the grace for photos starts',
  request: { params: idParam },
  responses: running,
});

const closeSubmissionsRoute = createRoute({
  method: 'post',
  path: '/{id}/close-submissions',
  tags: [TAG],
  summary: 'Take no more photos, before the grace is over',
  request: { params: idParam },
  responses: running,
});

const createSubmissionRoute = createRoute({
  method: 'post',
  path: '/{id}/submissions',
  tags: [TAG],
  summary:
    'Send a work (those who joined, while drawing and in the grace): PUTs for the photo and the phone’s image',
  request: { params: idParam, ...body(createLiveEventSubmissionSchema) },
  responses: {
    201: json(liveEventSubmissionTicketSchema, 'The work’s draft and where to put its files'),
    404: notFound,
    ...errorResponses,
  },
});

const completeSubmissionRoute = createRoute({
  method: 'post',
  path: '/{id}/submissions/complete',
  tags: [TAG],
  summary:
    'Both files are up: the work counts from when its photo arrived (LIVE_EVENT_SUBMISSION_LATE after the grace); it replaces the last one',
  request: { params: idParam, ...body(completeLiveEventSubmissionSchema) },
  responses: {
    200: json(liveEventSubmissionSchema, 'The work that counts now'),
    404: notFound,
    ...errorResponses,
  },
});

const startVotingRoute = createRoute({
  method: 'post',
  path: '/{id}/start-voting',
  tags: [TAG],
  summary: 'Photos are closed: the works get a shuffled order and the first slide comes up',
  request: { params: idParam },
  responses: running,
});

const pauseVotingRoute = createRoute({
  method: 'post',
  path: '/{id}/pause-voting',
  tags: [TAG],
  summary: 'Hold the slide on the stage; no votes while paused',
  request: { params: idParam },
  responses: running,
});

const resumeVotingRoute = createRoute({
  method: 'post',
  path: '/{id}/resume-voting',
  tags: [TAG],
  summary: 'Go on with the time the slide had left',
  request: { params: idParam },
  responses: running,
});

const skipSlideRoute = createRoute({
  method: 'post',
  path: '/{id}/skip-slide',
  tags: [TAG],
  summary: 'Bring up the next work now (the slide named, so a double click skips one)',
  request: { params: idParam, ...body(skipLiveSlideSchema) },
  responses: running,
});

const hideSubmissionRoute = createRoute({
  method: 'post',
  path: '/{id}/submissions/{submissionId}/hide',
  tags: [TAG],
  summary: 'Take a work off the stage for good, logged; its votes do not count',
  request: { params: z.object({ id: z.uuid(), submissionId: z.uuid() }) },
  responses: running,
});

const openResultsRoute = createRoute({
  method: 'post',
  path: '/{id}/open-results',
  tags: [TAG],
  summary:
    'Every slide shown: the places are worked out from the votes and kept; nothing is revealed yet (LIVE_EVENT_RESULTS_NOT_READY before)',
  request: { params: idParam },
  responses: running,
});

const revealResultRoute = createRoute({
  method: 'post',
  path: '/{id}/reveal-result',
  tags: [TAG],
  summary:
    'The next of the first five comes up on the stage, from the fifth (the count shown named, so a double click reveals one); the last finishes the event',
  request: { params: idParam, ...body(revealLiveResultSchema) },
  responses: running,
});

const shareResultsRoute = createRoute({
  method: 'post',
  path: '/{id}/share-results',
  tags: [TAG],
  summary: 'A results post in the club (once; asking again gives the same post)',
  request: { params: idParam },
  responses: {
    200: json(liveEventSharedSchema, 'The results post'),
    404: notFound,
    ...errorResponses,
  },
});

const voteRoute = createRoute({
  method: 'post',
  path: '/{id}/votes',
  tags: [TAG],
  summary:
    'Score the work on the stage, 1–5: once (LIVE_EVENT_VOTE_DUPLICATE), not one’s own, only while its slide is up (LIVE_EVENT_VOTE_CLOSED)',
  request: { params: idParam, ...body(castLiveEventVoteSchema) },
  responses: {
    201: json(liveEventVoteSchema, 'The vote taken'),
    404: notFound,
    ...errorResponses,
  },
});

/** A comment line keeps proxies from closing a quiet stream. */
export const LIVE_STREAM_HEARTBEAT_MS = 15_000;

export interface LiveEventRouteDeps {
  db: Db;
  getSession: GetSession;
  storage: Storage;
  revalidator: Revalidator;
  jobs: JobQueue;
  channel: LiveChannel;
  logger: Logger;
  /** Server digitization is set up (works are digitized ahead of the queue). */
  digitizer: boolean;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/**
 * /api/v1/live-events (ROADMAP 11.1, 11.2). Reading, the live channel and its polling
 * fallback are open (each checks who may see the event); the management view and writes
 * need a session.
 */
export function createLiveEventRoutes({
  db,
  getSession,
  storage,
  revalidator,
  jobs,
  channel,
  logger,
  digitizer,
}: LiveEventRouteDeps) {
  const router = createRouter();
  const required = requireSession(getSession);
  router.use((c, next) =>
    c.req.method === 'GET' && !c.req.path.endsWith('/manage') ? next() : required(c, next),
  );
  // ARCHITECTURE.md §11; codes are guessed, so trying them is limited tightly (EVENTS.md §10).
  router.post('/join-by-code', rateLimit({ limit: 10, windowMs: MINUTE, key: byUser }));
  router.post('/:id/media/upload-url', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));
  router.post('/:id/join', rateLimit({ limit: 20, windowMs: MINUTE, key: byUser }));
  router.post('/:id/leave', rateLimit({ limit: 20, windowMs: MINUTE, key: byUser }));
  router.post('/:id/submissions', rateLimit({ limit: 10, windowMs: MINUTE, key: byUser }));
  const writeLimit = rateLimit({ limit: 60, windowMs: MINUTE, key: byUser });
  router.on(['PATCH', 'DELETE'], ['/:id'], writeLimit);
  router.post('/:id/*', writeLimit);

  const viewer = (c: Context<AppEnv>) => getSession(c.req.raw.headers);
  const id = (c: { req: { valid: (target: 'param') => { id: string } } }) =>
    c.req.valid('param').id;
  const run = { db, storage, jobs, revalidator, logger };
  const submit = { db, storage, jobs, logger, digitizer };

  return router
    .openapi(listRoute, async (c) => c.json(await listLiveEvents(db, c.req.valid('query')), 200))
    .openapi(streamRoute, async (c) => {
      const eventId = id(c);
      const who = await liveViewer(db, await viewer(c), eventId);
      const response = streamSSE(c, async (stream) => {
        await stream.write('retry: 1000\n\n');
        await new Promise<void>((resolve) => {
          // Only the newest state matters: a slow reader skips the ones it missed.
          let pending: LoadedLiveState | null = null;
          let writing = false;
          let unsubscribe = () => {};
          const finish = () => {
            clearInterval(heartbeat);
            unsubscribe();
            resolve();
          };
          const pump = async () => {
            writing = true;
            while (pending && !stream.aborted && !stream.closed) {
              const state = liveStateFor(pending, who, new Date());
              pending = null;
              await stream.writeSSE({ id: String(state.revision), data: JSON.stringify(state) });
            }
            writing = false;
          };
          const heartbeat = setInterval(() => {
            if (!writing) void stream.write(': ping\n\n');
          }, LIVE_STREAM_HEARTBEAT_MS);
          stream.onAbort(finish);
          unsubscribe = channel.subscribe(eventId, {
            send(state) {
              pending = state;
              if (!writing) void pump();
            },
            end: finish,
          });
        });
      });
      // Proxies (Next.js's rewrite, nginx) must pass each message on as it comes.
      c.header('Cache-Control', 'no-cache, no-transform');
      c.header('X-Accel-Buffering', 'no');
      return response;
    })
    .openapi(stateRoute, async (c) =>
      c.json(await getLiveEventState(db, storage, await viewer(c), id(c)), 200),
    )
    .openapi(createSubmissionRoute, async (c) =>
      c.json(await createSubmission(submit, c.get('actor'), id(c), c.req.valid('json')), 201),
    )
    .openapi(completeSubmissionRoute, async (c) =>
      c.json(await completeSubmission(submit, c.get('actor'), id(c), c.req.valid('json')), 200),
    )
    .openapi(startDrawingRoute, async (c) =>
      c.json(await startDrawing(run, c.get('actor'), id(c)), 200),
    )
    .openapi(extendDrawingRoute, async (c) =>
      c.json(await extendDrawing(run, c.get('actor'), id(c), c.req.valid('json')), 200),
    )
    .openapi(endDrawingRoute, async (c) =>
      c.json(await endDrawing(run, c.get('actor'), id(c)), 200),
    )
    .openapi(closeSubmissionsRoute, async (c) =>
      c.json(await closeSubmissions(run, c.get('actor'), id(c)), 200),
    )
    .openapi(startVotingRoute, async (c) =>
      c.json(await startVoting(run, c.get('actor'), id(c)), 200),
    )
    .openapi(pauseVotingRoute, async (c) =>
      c.json(await pauseVoting(run, c.get('actor'), id(c)), 200),
    )
    .openapi(resumeVotingRoute, async (c) =>
      c.json(await resumeVoting(run, c.get('actor'), id(c)), 200),
    )
    .openapi(skipSlideRoute, async (c) =>
      c.json(await skipSlide(run, c.get('actor'), id(c), c.req.valid('json')), 200),
    )
    .openapi(hideSubmissionRoute, async (c) => {
      const params = c.req.valid('param');
      return c.json(await hideSubmission(run, c.get('actor'), params.id, params.submissionId), 200);
    })
    .openapi(openResultsRoute, async (c) =>
      c.json(await openResults(run, c.get('actor'), id(c)), 200),
    )
    .openapi(revealResultRoute, async (c) =>
      c.json(await revealResult(run, c.get('actor'), id(c), c.req.valid('json')), 200),
    )
    .openapi(shareResultsRoute, async (c) =>
      c.json(await shareResults(run, c.get('actor'), id(c)), 200),
    )
    .openapi(voteRoute, async (c) =>
      c.json(await castVote(db, c.get('actor'), id(c), c.req.valid('json')), 201),
    )
    .openapi(manageRoute, async (c) =>
      c.json(await getManagedLiveEvent(db, c.get('actor'), id(c)), 200),
    )
    .openapi(detailRoute, async (c) =>
      c.json(await getLiveEventPage(db, storage, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(joinByCodeRoute, async (c) =>
      c.json(await joinLiveEventByCode(db, c.get('actor'), c.req.valid('json').code), 200),
    )
    .openapi(updateRoute, async (c) =>
      c.json(
        await updateLiveEvent(db, storage, revalidator, c.get('actor'), id(c), c.req.valid('json')),
        200,
      ),
    )
    .openapi(deleteRoute, async (c) => {
      await deleteLiveEvent(db, storage, c.get('actor'), id(c));
      return c.body(null, 204);
    })
    .openapi(publishRoute, async (c) =>
      c.json(await publishLiveEvent(db, revalidator, c.get('logger'), c.get('actor'), id(c)), 200),
    )
    .openapi(openLobbyRoute, async (c) =>
      c.json(await openLobby(db, revalidator, c.get('actor'), id(c)), 200),
    )
    .openapi(cancelRoute, async (c) =>
      c.json(await cancelLiveEvent(db, revalidator, c.get('actor'), id(c)), 200),
    )
    .openapi(joinRoute, async (c) => c.json(await joinLiveEvent(db, c.get('actor'), id(c)), 200))
    .openapi(leaveRoute, async (c) => c.json(await leaveLiveEvent(db, c.get('actor'), id(c)), 200))
    .openapi(uploadUrlRoute, async (c) =>
      c.json(
        await createLiveEventUploadUrl(db, storage, c.get('actor'), id(c), c.req.valid('json')),
        200,
      ),
    )
    .openapi(completeUploadRoute, async (c) =>
      c.json(
        await completeLiveEventUpload(
          db,
          storage,
          revalidator,
          c.get('actor'),
          id(c),
          c.req.valid('json'),
        ),
        200,
      ),
    );
}
