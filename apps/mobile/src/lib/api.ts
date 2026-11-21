import type { AppType } from '@tuval/api';
import { hc } from 'hono/client';

import { authClient } from './auth';
import { apiBaseUrl } from './config';

export { apiBaseUrl } from './config';

/**
 * Typed API client (CLAUDE.md, mobile rules): paths, inputs and responses come from the
 * API's route types, the same client the web uses. Each request carries the session
 * cookie from the secure store; `credentials: 'omit'` keeps the platform's own cookie jar
 * out of it, so the stored cookie is the only one sent.
 */
export const api = hc<AppType>(apiBaseUrl(), {
  headers: async (): Promise<Record<string, string>> => {
    const cookie = await authClient.getCookie();
    return cookie ? { cookie } : {};
  },
  init: { credentials: 'omit' },
}).api.v1;

/** The error code of a failed API response, or null when the body is not our error format. */
export async function errorCodeOf(res: { json(): Promise<unknown> }): Promise<string | null> {
  try {
    const body = await res.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const { error } = body as { error: { code?: unknown } };
      return typeof error.code === 'string' ? error.code : null;
    }
    return null;
  } catch {
    return null;
  }
}
