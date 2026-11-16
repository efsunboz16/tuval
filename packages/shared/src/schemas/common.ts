import { z } from 'zod';

import { ERROR_STATUS, type ErrorBody, type ErrorCode } from '../errors';

export const errorCodeSchema = z.enum(Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]]);

/** Response schema of every failed request. */
export const errorBodySchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.record(z.string(), z.unknown()),
  }),
}) satisfies z.ZodType<ErrorBody>;

export const PAGE_LIMIT_DEFAULT = 24;
export const PAGE_LIMIT_MAX = 48;

/** Query string of every cursor-paginated list endpoint: `?cursor=&limit=`. */
export const paginationQuerySchema = z.object({
  /** Opaque value from the previous page's `nextCursor`. */
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(PAGE_LIMIT_DEFAULT),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** Wraps an item schema in the standard list envelope. `nextCursor` is null on the last page. */
export function paginatedSchema<Item extends z.ZodType>(item: Item) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
}
