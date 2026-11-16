import type { MiddlewareHandler } from 'hono';
import type { RequestIdVariables } from 'hono/request-id';
import { pino, type Logger } from 'pino';

export type { Logger };

export interface LoggerOptions {
  level: string;
  /** Human-readable output for local development; JSON otherwise. */
  pretty: boolean;
}

export function createLogger({ level, pretty }: LoggerOptions): Logger {
  return pino({
    level,
    // Defence in depth: these must never reach the logs even if an object is logged whole.
    redact: {
      paths: ['*.authorization', '*.cookie', '*.password', '*.token', '*.email'],
      censor: '[redacted]',
    },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
  });
}

export type LoggerVariables = RequestIdVariables & { logger: Logger };

/**
 * Attaches a request-scoped child logger and writes one line per request.
 * Only the path is logged, never the query string (it can carry tokens).
 * Must run after `requestId()`.
 */
export function requestLogger(logger: Logger): MiddlewareHandler<{ Variables: LoggerVariables }> {
  return async (c, next) => {
    const log = logger.child({ requestId: c.get('requestId') });
    c.set('logger', log);

    const startedAt = performance.now();
    await next();

    log.info(
      {
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Math.round(performance.now() - startedAt),
      },
      'request',
    );
  };
}
