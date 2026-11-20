import { describe, expect, it } from 'vitest';

import {
  artworkCacheTag,
  clubCacheTag,
  profileCacheTag,
  revalidateRequestSchema,
} from './cache-tags';

const ID = '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f70';

describe('revalidateRequestSchema', () => {
  it('accepts the tags the web caches under', () => {
    const tags = [
      'home',
      'gallery',
      'posts',
      'search',
      'clubs',
      artworkCacheTag(ID),
      profileCacheTag('efsun.y'),
      clubCacheTag('cagdas-resim-kulubu-k3f9'),
    ];
    expect(revalidateRequestSchema.parse({ tags })).toEqual({ tags });
  });

  it.each([
    ['no tags', []],
    ['an unknown tag', ['everything']],
    ['a malformed artwork tag', ['artwork:1']],
    ['a profile tag that is not a username', ['profile:Efsun Y']],
    ['a club tag that is not a slug', ['club:Resim Kulübü']],
    ['too many tags', Array.from({ length: 51 }, () => 'home')],
  ])('refuses %s', (_, tags) => {
    expect(revalidateRequestSchema.safeParse({ tags }).success).toBe(false);
  });
});
