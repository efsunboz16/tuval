import { describe, expect, it } from 'vitest';

import { searchQuerySchema, searchSummaryQuerySchema } from './search';

describe('search queries', () => {
  it('folds the query like stored search text', () => {
    expect(searchSummaryQuerySchema.parse({ q: '  İZMİR  Işık! ' })).toEqual({ q: 'izmir isik' });
    expect(searchQuerySchema.parse({ q: 'Çağ' })).toEqual({ q: 'cag', limit: 24 });
  });

  it.each([
    ['a single letter', 'a'],
    ['only punctuation', '?!.'],
    ['a query that is too long', 'x'.repeat(101)],
  ])('refuses %s', (_, q) => {
    expect(searchSummaryQuerySchema.safeParse({ q }).success).toBe(false);
  });
});
