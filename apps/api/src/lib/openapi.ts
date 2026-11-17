import type { z } from '@hono/zod-openapi';
import { errorBodySchema } from '@tuval/shared';

/** A JSON response (or body) entry for createRoute(). */
export const json = <Schema extends z.ZodType>(schema: Schema, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

/** The error responses every authenticated write can give. */
export const errorResponses = {
  400: json(errorBodySchema, 'Validation failed'),
  401: json(errorBodySchema, 'Not signed in'),
  403: json(errorBodySchema, 'Not allowed'),
  429: json(errorBodySchema, 'Too many requests'),
};
