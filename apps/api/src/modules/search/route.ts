import { createRoute } from '@hono/zod-openapi';
import {
  searchArtistsPageSchema,
  searchArtworksPageSchema,
  searchClubsPageSchema,
  searchQuerySchema,
  searchSummaryQuerySchema,
  searchSummarySchema,
} from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { createRouter } from '../../lib/router';
import type { Storage } from '../../lib/storage';
import { searchArtistsPage, searchArtworksPage, searchClubsPage, searchSummary } from './service';

const summaryRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Search'],
  summary: 'The first artists, artworks and clubs matching a query, with how many there are',
  request: { query: searchSummaryQuerySchema },
  responses: {
    200: json(searchSummarySchema, 'The first results of each kind'),
    400: errorResponses[400],
  },
});

const pageRoute = <Path extends string, Schema extends Parameters<typeof json>[0]>(
  path: Path,
  summary: string,
  schema: Schema,
) =>
  createRoute({
    method: 'get',
    path,
    tags: ['Search'],
    summary,
    request: { query: searchQuerySchema },
    responses: { 200: json(schema, 'A page of results'), 400: errorResponses[400] },
  });

const artistsRoute = pageRoute('/artists', 'Artists matching a query', searchArtistsPageSchema);
const artworksRoute = pageRoute('/artworks', 'Artworks matching a query', searchArtworksPageSchema);
const clubsRoute = pageRoute('/clubs', 'Clubs matching a query', searchClubsPageSchema);

/** The same for everyone: shared caches may keep results a minute. */
const SEARCH_MAX_AGE_SECONDS = 60;
const shared = (c: Context) =>
  c.header('Cache-Control', `public, max-age=${SEARCH_MAX_AGE_SECONDS}`);

export interface SearchRouteDeps {
  db: Db;
  storage: Storage;
}

/** /api/v1/search */
export function createSearchRoutes({ db, storage }: SearchRouteDeps) {
  return createRouter()
    .openapi(summaryRoute, async (c) => {
      shared(c);
      return c.json(await searchSummary(db, storage, c.req.valid('query').q), 200);
    })
    .openapi(artistsRoute, async (c) => {
      shared(c);
      return c.json(await searchArtistsPage(db, c.req.valid('query')), 200);
    })
    .openapi(artworksRoute, async (c) => {
      shared(c);
      return c.json(await searchArtworksPage(db, storage, c.req.valid('query')), 200);
    })
    .openapi(clubsRoute, async (c) => {
      shared(c);
      return c.json(await searchClubsPage(db, c.req.valid('query')), 200);
    });
}
