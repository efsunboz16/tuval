import { ERROR_STATUS, type ErrorBody, type ErrorCode } from '@tuval/shared';
import type { Context, ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { LoggerVariables } from './logger';

/** Throw this from services and routes; the central handler turns it into the response. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}

export function errorBody(
  code: ErrorCode,
  message: string,
  details: Record<string, unknown> = {},
): ErrorBody {
  return { error: { code, message, details } };
}

export function errorResponse(
  c: Context,
  code: ErrorCode,
  message: string,
  details: Record<string, unknown> = {},
) {
  return c.json(errorBody(code, message, details), ERROR_STATUS[code] as ContentfulStatusCode);
}

/** Maps a framework-level HTTP status (body limit, bad JSON, ...) to one of our codes. */
function codeForStatus(status: number): ErrorCode {
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 400 && status < 500) return 'VALIDATION_ERROR';
  return 'INTERNAL_ERROR';
}

export const handleError: ErrorHandler<{ Variables: LoggerVariables }> = (error, c) => {
  if (error instanceof AppError) {
    return errorResponse(c, error.code, error.message, error.details);
  }

  if (error instanceof HTTPException && error.status < 500) {
    const body = errorBody(codeForStatus(error.status), error.message || 'Request failed');
    return c.json(body, error.status);
  }

  // Unexpected: log everything, tell the client nothing about internals.
  c.get('logger').error({ err: error }, 'unhandled error');
  return errorResponse(c, 'INTERNAL_ERROR', 'Something went wrong');
};

export const handleNotFound: NotFoundHandler = (c) =>
  errorResponse(c, 'NOT_FOUND', 'Route not found');
