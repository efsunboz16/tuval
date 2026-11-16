import type { Context, MiddlewareHandler } from 'hono';

import { AppError } from './errors';

export interface RateLimitOptions {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
  /** Who is being limited, e.g. the user id. */
  key: (c: Context) => string;
  now?: () => number;
}

/**
 * Fixed-window, in-memory rate limiter. Good for a single instance; counters reset on
 * restart and are not shared between instances (ARCHITECTURE.md §11: move to a
 * Postgres store when there is more than one).
 */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
  const { limit, windowMs, key, now = Date.now } = options;
  const windows = new Map<string, { count: number; resetAt: number }>();

  return async (c, next) => {
    const time = now();
    const id = key(c);

    let window = windows.get(id);
    if (!window || window.resetAt <= time) {
      // Keep the map from growing without bound.
      if (windows.size > 10_000) {
        for (const [other, entry] of windows) if (entry.resetAt <= time) windows.delete(other);
      }
      window = { count: 0, resetAt: time + windowMs };
      windows.set(id, window);
    }

    window.count += 1;
    if (window.count > limit) {
      const retryAfterSeconds = Math.ceil((window.resetAt - time) / 1000);
      c.header('Retry-After', String(retryAfterSeconds));
      throw new AppError('RATE_LIMITED', 'Too many requests', { retryAfterSeconds });
    }

    await next();
  };
}
