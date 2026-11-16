import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ERROR_STATUS, isErrorCode } from '../errors';
import {
  errorBodySchema,
  PAGE_LIMIT_DEFAULT,
  PAGE_LIMIT_MAX,
  paginatedSchema,
  paginationQuerySchema,
} from './common';

describe('errorBodySchema', () => {
  it('accepts every known error code', () => {
    for (const code of Object.keys(ERROR_STATUS)) {
      const body = { error: { code, message: 'x', details: {} } };
      expect(errorBodySchema.safeParse(body).success).toBe(true);
    }
  });

  it('rejects unknown codes and missing details', () => {
    expect(
      errorBodySchema.safeParse({ error: { code: 'NOPE', message: 'x', details: {} } }).success,
    ).toBe(false);
    expect(errorBodySchema.safeParse({ error: { code: 'NOT_FOUND', message: 'x' } }).success).toBe(
      false,
    );
  });
});

describe('isErrorCode', () => {
  it('recognises known codes only', () => {
    expect(isErrorCode('CONFLICT')).toBe(true);
    expect(isErrorCode('conflict')).toBe(false);
    expect(isErrorCode('toString')).toBe(false);
    expect(isErrorCode(404)).toBe(false);
    expect(isErrorCode(undefined)).toBe(false);
  });
});

describe('ERROR_STATUS', () => {
  it('maps every code to a 4xx or 5xx status', () => {
    for (const status of Object.values(ERROR_STATUS)) {
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(600);
    }
  });
});

describe('paginationQuerySchema', () => {
  it('applies the default limit', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: PAGE_LIMIT_DEFAULT });
  });

  it('coerces the limit from a query string', () => {
    expect(paginationQuerySchema.parse({ limit: '12', cursor: 'abc' })).toEqual({
      limit: 12,
      cursor: 'abc',
    });
  });

  it('enforces the 1..48 range', () => {
    expect(paginationQuerySchema.safeParse({ limit: String(PAGE_LIMIT_MAX) }).success).toBe(true);
    expect(paginationQuerySchema.safeParse({ limit: String(PAGE_LIMIT_MAX + 1) }).success).toBe(
      false,
    );
    expect(paginationQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: '2.5' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: 'abc' }).success).toBe(false);
  });

  it('rejects an empty cursor', () => {
    expect(paginationQuerySchema.safeParse({ cursor: '' }).success).toBe(false);
  });
});

describe('paginatedSchema', () => {
  const schema = paginatedSchema(z.object({ id: z.string() }));

  it('accepts a page with and without a next cursor', () => {
    expect(schema.safeParse({ items: [{ id: 'a' }], nextCursor: 'c1' }).success).toBe(true);
    expect(schema.safeParse({ items: [], nextCursor: null }).success).toBe(true);
  });

  it('strips fields the item schema does not declare', () => {
    const parsed = schema.parse({ items: [{ id: 'a', email: 'x@example.com' }], nextCursor: null });
    expect(parsed.items[0]).toEqual({ id: 'a' });
  });
});
