import { describe, expect, it } from 'vitest';

import {
  artworkDraftSchema,
  artworkOrderSchema,
  artworkTagsSchema,
  artworkUpdateSchema,
  galleryQuerySchema,
} from './artwork';

const file = { mime: 'image/jpeg', bytes: 1000, width: 3000, height: 4000, sha256: 'a'.repeat(64) };
const draft = { title: 'Gece', medium: 'suluboya', file };

describe('artwork schemas', () => {
  it('folds tags to lowercase Turkish, single spaces, without repeats', () => {
    expect(artworkTagsSchema.parse([' İzmir ', 'izmir', 'IŞIK  oyunu', 'Işık oyunu'])).toEqual([
      'izmir',
      'ışık oyunu',
    ]);
    expect(artworkTagsSchema.safeParse(['']).success).toBe(false);
    expect(artworkTagsSchema.safeParse(['x'.repeat(33)]).success).toBe(false);
    expect(artworkTagsSchema.safeParse(Array.from({ length: 11 }, (_, n) => `t${n}`)).success).toBe(
      false,
    );
    // Repeats do not count towards the limit.
    expect(artworkTagsSchema.parse(Array.from({ length: 12 }, () => 'aynı'))).toEqual(['aynı']);
  });

  it('defaults a draft to the portfolio and trims its text', () => {
    const parsed = artworkDraftSchema.parse({ ...draft, title: '  Gece  ', mediumNote: '  ' });
    expect(parsed).toMatchObject({ title: 'Gece', visibility: 'profile', mediumNote: null });
  });

  it.each([
    ['an empty title', { title: '   ' }],
    ['two decimals in a dimension', { heightCm: 10.25 }],
    ['a negative dimension', { widthCm: -1 }],
    ['a year in the future', { year: new Date().getFullYear() + 1 }],
    ['an unknown technique', { medium: 'yagliboya' }],
  ])('refuses %s', (_, change) => {
    expect(artworkDraftSchema.safeParse({ ...draft, ...change }).success).toBe(false);
  });

  it('accepts one decimal in a dimension and this year', () => {
    expect(
      artworkDraftSchema.safeParse({ ...draft, heightCm: 29.7, year: new Date().getFullYear() })
        .success,
    ).toBe(true);
  });

  it('limits the file to the accepted types, 25 MB and 40 MP', () => {
    const parse = (change: object) =>
      artworkDraftSchema.safeParse({ ...draft, file: { ...file, ...change } }).success;
    expect(parse({ mime: 'image/heic' })).toBe(false);
    expect(parse({ bytes: 25 * 1024 * 1024 + 1 })).toBe(false);
    expect(parse({ width: 8000, height: 5000 })).toBe(true);
    expect(parse({ width: 8000, height: 5001 })).toBe(false);
  });

  it('takes up to two extra frames of a burst, checked like the photo', () => {
    const parse = (extraFrames: unknown) => artworkDraftSchema.safeParse({ ...draft, extraFrames });
    expect(artworkDraftSchema.parse(draft).extraFrames).toEqual([]);
    expect(parse([file, file]).success).toBe(true);
    expect(parse([file, file, file]).success).toBe(false);
    expect(parse([{ ...file, bytes: 0 }]).success).toBe(false);
  });

  it('lets an edit clear optional fields and change nothing else', () => {
    expect(artworkUpdateSchema.parse({ description: '', year: null })).toEqual({
      description: null,
      year: null,
    });
    expect(artworkUpdateSchema.parse({})).toEqual({});
  });

  it('takes only valid, distinct positions in an order', () => {
    const id = '0190f5a2-7c1e-7b3a-9d4e-aaaaaaaaaaaa';
    expect(artworkOrderSchema.safeParse([{ artworkId: id, position: 'a0' }]).success).toBe(true);
    expect(artworkOrderSchema.safeParse([{ artworkId: id, position: 'a 0' }]).success).toBe(false);
    expect(artworkOrderSchema.safeParse([]).success).toBe(false);
  });
});

describe('galleryQuerySchema', () => {
  it('defaults to the newest works and folds the tag', () => {
    expect(galleryQuerySchema.parse({})).toEqual({ limit: 24, sort: 'recent' });
    expect(
      galleryQuerySchema.parse({ tag: ' İzmir ', medium: 'suluboya', sort: 'popular' }),
    ).toEqual({ limit: 24, tag: 'izmir', medium: 'suluboya', sort: 'popular' });
  });

  it.each([
    ['an unknown technique', { medium: 'yagliboya' }],
    ['an unknown order', { sort: 'oldest' }],
    ['an empty tag', { tag: '  ' }],
    ['a tag that is too long', { tag: 'x'.repeat(33) }],
  ])('refuses %s', (_, query) => {
    expect(galleryQuerySchema.safeParse(query).success).toBe(false);
  });
});
