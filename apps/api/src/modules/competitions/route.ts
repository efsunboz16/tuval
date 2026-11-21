import { createRoute, z } from '@hono/zod-openapi';
import {
  competitionCandidatesSchema,
  competitionDetailSchema,
  competitionEntriesPageSchema,
  competitionEntriesQuerySchema,
  competitionEntrySchema,
  competitionMediaCompleteSchema,
  competitionMediaUploadRequestSchema,
  competitionsPageSchema,
  competitionsQuerySchema,
  enterCompetitionSchema,
  errorBodySchema,
  judgeEntrySchema,
  managedCompetitionSchema,
  mediaUploadTicketSchema,
  publishResultsSchema,
  updateCompetitionSchema,
} from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { completeCompetitionUpload, createCompetitionUploadUrl } from './media';
import {
  cancelCompetition,
  deleteCompetition,
  enterCompetition,
  getCompetition,
  getManagedCompetition,
  judgeEntry,
  listCompetitionCandidates,
  listCompetitionEntries,
  listCompetitions,
  publishCompetition,
  publishResults,
  updateCompetition,
  withdrawEntry,
} from './service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const idParam = z.object({ id: z.uuid() });
const entryParams = z.object({ id: z.uuid(), entryId: z.uuid() });
const notFound = json(errorBodySchema, 'No such competition, or it is not visible to you');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});
const managed = {
  200: json(managedCompetitionSchema, 'Competition'),
  404: notFound,
  ...errorResponses,
};

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Competitions'],
  summary: 'Competitions of listed clubs: open (nearest deadline first), upcoming or past',
  request: { query: competitionsQuerySchema },
  responses: {
    200: json(competitionsPageSchema, 'A page of competitions'),
    400: errorResponses[400],
  },
});

const detailRoute = createRoute({
  method: 'get',
  path: '/{slug}',
  tags: ['Competitions'],
  summary: 'A competition for its page, with what the viewer may do',
  request: { params: z.object({ slug: z.string().min(1).max(200) }) },
  responses: { 200: json(competitionDetailSchema, 'Competition'), 404: notFound },
});

const manageRoute = createRoute({
  method: 'get',
  path: '/{id}/manage',
  tags: ['Competitions'],
  summary: 'A competition in any state, for its wizard and jury (the club’s admins)',
  request: { params: idParam },
  responses: managed,
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Competitions'],
  summary: 'Change the competition; once out, entry conditions are fixed (COMPETITION_LOCKED)',
  request: { params: idParam, ...body(updateCompetitionSchema) },
  responses: managed,
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Competitions'],
  summary: 'Delete a draft (a published competition is cancelled instead)',
  request: { params: idParam },
  responses: { 204: { description: 'Deleted' }, 404: notFound, ...errorResponses },
});

const publishRoute = createRoute({
  method: 'post',
  path: '/{id}/publish',
  tags: ['Competitions'],
  summary: 'Put the competition out, with its announcement post in the magazine',
  request: { params: idParam },
  responses: managed,
});

const cancelRoute = createRoute({
  method: 'post',
  path: '/{id}/cancel',
  tags: ['Competitions'],
  summary: 'Cancel a running competition; its posts leave the magazine',
  request: { params: idParam },
  responses: managed,
});

const entriesRoute = createRoute({
  method: 'get',
  path: '/{id}/entries',
  tags: ['Competitions'],
  summary: 'The entries, as the competition shows them (the jury sees all)',
  request: { params: idParam, query: competitionEntriesQuerySchema },
  responses: {
    200: json(competitionEntriesPageSchema, 'A page of entries'),
    404: notFound,
    ...errorResponses,
  },
});

const candidatesRoute = createRoute({
  method: 'get',
  path: '/{id}/candidates',
  tags: ['Competitions'],
  summary: 'The viewer’s own works that may be entered, and which are',
  request: { params: idParam },
  responses: {
    200: json(competitionCandidatesSchema, 'Works'),
    404: notFound,
    ...errorResponses,
  },
});

const enterRoute = createRoute({
  method: 'post',
  path: '/{id}/entries',
  tags: ['Competitions'],
  summary: 'Enter one’s own work, with an optional statement',
  request: { params: idParam, ...body(enterCompetitionSchema) },
  responses: { 201: json(competitionEntrySchema, 'Entry'), 404: notFound, ...errorResponses },
});

const withdrawRoute = createRoute({
  method: 'delete',
  path: '/{id}/entries/{entryId}',
  tags: ['Competitions'],
  summary: 'Withdraw one’s own entry, until the deadline',
  request: { params: entryParams },
  responses: { 204: { description: 'Withdrawn' }, 404: notFound, ...errorResponses },
});

const judgeRoute = createRoute({
  method: 'patch',
  path: '/{id}/entries/{entryId}',
  tags: ['Competitions'],
  summary: 'The jury’s marks: shortlist, disqualify, rank and award',
  request: { params: entryParams, ...body(judgeEntrySchema) },
  responses: { 200: json(competitionEntrySchema, 'Entry'), 404: notFound, ...errorResponses },
});

const resultsRoute = createRoute({
  method: 'post',
  path: '/{id}/results',
  tags: ['Competitions'],
  summary: 'Publish the results: placings, a results post, and badges on the works',
  request: { params: idParam, ...body(publishResultsSchema) },
  responses: managed,
});

const uploadUrlRoute = createRoute({
  method: 'post',
  path: '/{id}/media/upload-url',
  tags: ['Competitions'],
  summary: 'Presigned PUT for the competition’s cover (up to 10 MB)',
  request: { params: idParam, ...body(competitionMediaUploadRequestSchema) },
  responses: {
    200: json(mediaUploadTicketSchema, 'Upload ticket'),
    404: notFound,
    ...errorResponses,
  },
});

const completeUploadRoute = createRoute({
  method: 'post',
  path: '/{id}/media/complete',
  tags: ['Competitions'],
  summary: 'Process a finished upload and set it as the cover',
  request: { params: idParam, ...body(competitionMediaCompleteSchema) },
  responses: managed,
});

export interface CompetitionRouteDeps {
  db: Db;
  getSession: GetSession;
  storage: Storage;
  revalidator: Revalidator;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** /api/v1/competitions (ROADMAP 6.7). Reading is open; the management view and writes need a session. */
export function createCompetitionRoutes({
  db,
  getSession,
  storage,
  revalidator,
}: CompetitionRouteDeps) {
  const router = createRouter();
  const required = requireSession(getSession);
  router.use((c, next) =>
    c.req.method === 'GET' && !c.req.path.endsWith('/manage') ? next() : required(c, next),
  );
  // ARCHITECTURE.md §11.
  router.post('/:id/media/upload-url', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));
  router.post('/:id/entries', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));
  const writeLimit = rateLimit({ limit: 60, windowMs: MINUTE, key: byUser });
  router.on(['POST', 'PATCH', 'DELETE'], ['/:id', '/:id/*'], writeLimit);

  const viewer = (c: Context<AppEnv>) => getSession(c.req.raw.headers);

  return router
    .openapi(listRoute, async (c) => c.json(await listCompetitions(db, c.req.valid('query')), 200))
    .openapi(manageRoute, async (c) =>
      c.json(await getManagedCompetition(db, c.get('actor'), c.req.valid('param').id), 200),
    )
    .openapi(detailRoute, async (c) =>
      c.json(await getCompetition(db, storage, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(updateRoute, async (c) =>
      c.json(
        await updateCompetition(
          db,
          storage,
          revalidator,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(deleteRoute, async (c) => {
      await deleteCompetition(db, storage, c.get('actor'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .openapi(publishRoute, async (c) =>
      c.json(
        await publishCompetition(
          db,
          revalidator,
          c.get('logger'),
          c.get('actor'),
          c.req.valid('param').id,
        ),
        200,
      ),
    )
    .openapi(cancelRoute, async (c) =>
      c.json(
        await cancelCompetition(db, revalidator, c.get('actor'), c.req.valid('param').id),
        200,
      ),
    )
    .openapi(entriesRoute, async (c) =>
      c.json(
        await listCompetitionEntries(
          db,
          storage,
          await viewer(c),
          c.req.valid('param').id,
          c.req.valid('query'),
        ),
        200,
      ),
    )
    .openapi(candidatesRoute, async (c) =>
      c.json(
        await listCompetitionCandidates(db, storage, await viewer(c), c.req.valid('param').id),
        200,
      ),
    )
    .openapi(enterRoute, async (c) =>
      c.json(
        await enterCompetition(
          db,
          storage,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        201,
      ),
    )
    .openapi(withdrawRoute, async (c) => {
      const { id, entryId } = c.req.valid('param');
      await withdrawEntry(db, c.get('actor'), id, entryId);
      return c.body(null, 204);
    })
    .openapi(judgeRoute, async (c) => {
      const { id, entryId } = c.req.valid('param');
      return c.json(
        await judgeEntry(db, storage, c.get('actor'), id, entryId, c.req.valid('json')),
        200,
      );
    })
    .openapi(resultsRoute, async (c) =>
      c.json(
        await publishResults(
          db,
          revalidator,
          c.get('logger'),
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(uploadUrlRoute, async (c) =>
      c.json(
        await createCompetitionUploadUrl(
          db,
          storage,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(completeUploadRoute, async (c) =>
      c.json(
        await completeCompetitionUpload(
          db,
          storage,
          revalidator,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    );
}
