import type { AppType } from '@tuval/api';
import { hc } from 'hono/client';

// Browser: this origin, through the /api rewrite in next.config.ts.
// Server components: straight to the API over the internal address.
// API_URL is not a NEXT_PUBLIC variable, so it never reaches the client bundle.
const baseUrl =
  typeof window === 'undefined' ? (process.env.API_URL ?? 'http://localhost:4000') : '/';

/**
 * Typed API client. Paths, inputs and responses come from the API's route types:
 *
 *   const res = await api.health.$get();
 *   const body = await res.json(); // { ok: boolean; db: 'up' | 'down' }
 */
export const api = hc<AppType>(baseUrl).api.v1;
