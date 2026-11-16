import { OpenAPIHono } from '@hono/zod-openapi';

import { errorResponse } from './errors';
import type { LoggerVariables } from './logger';

export interface AppEnv {
  Variables: LoggerVariables;
}

/**
 * Every router must be created here: the default hook is not inherited by
 * sub-routers, and it is what turns Zod failures into our error format.
 */
export function createRouter() {
  return new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (result.success) return;
      return errorResponse(c, 'VALIDATION_ERROR', 'Request validation failed', {
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    },
  });
}
