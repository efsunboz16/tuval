import { describe, expect, it } from 'vitest';

import {
  SEED_CATALOG,
  SEED_COUNTS,
  SEED_EMAIL_DOMAIN,
  seedDay,
  seedEmail,
  toTiptapDoc,
  validateCatalog,
  type SeedCatalog,
} from '.';

describe('seed catalog', () => {
  it('is consistent', () => {
    expect(validateCatalog(SEED_CATALOG)).toEqual([]);
  });

  it('has the sizes the roadmap asks for', () => {
    const { artworks, artists, clubs, posts, competitions } = SEED_CATALOG;
    expect(artworks.length).toBeGreaterThanOrEqual(SEED_COUNTS.artworks.min);
    expect(artworks.length).toBeLessThanOrEqual(SEED_COUNTS.artworks.max);
    expect(artists).toHaveLength(SEED_COUNTS.artists);
    expect(clubs).toHaveLength(SEED_COUNTS.clubs);
    expect(posts).toHaveLength(SEED_COUNTS.posts);
    expect(competitions).toHaveLength(SEED_COUNTS.competitions);
  });

  it('gives every artwork a source and a license', () => {
    for (const artwork of SEED_CATALOG.artworks) {
      expect(artwork.source.license).toBe('CC0-1.0');
      expect(artwork.source.originalTitle).not.toBe('');
      expect(artwork.source.originalArtist).not.toBe('');
    }
  });

  it('mixes proportions, with panoramas, and favours works on paper (DESIGN.md §11)', () => {
    const ratios = SEED_CATALOG.artworks.flatMap(({ widthCm, heightCm }) =>
      widthCm && heightCm ? [widthCm / heightCm] : [],
    );
    expect(ratios.some((ratio) => ratio < 0.9)).toBe(true);
    expect(ratios.some((ratio) => ratio > 1.1)).toBe(true);
    expect(ratios.some((ratio) => ratio >= 0.95 && ratio <= 1.05)).toBe(true);
    expect(ratios.filter((ratio) => ratio >= 2).length).toBeGreaterThanOrEqual(2);
    // A very tall one too (a pillar print), for the line hang.
    expect(ratios.some((ratio) => ratio <= 0.3)).toBe(true);

    const onPaper = SEED_CATALOG.artworks.filter((artwork) => artwork.surface === 'kagit');
    expect(onPaper.length / SEED_CATALOG.artworks.length).toBeGreaterThan(0.75);
  });

  it('hangs works on every artist and covers each post type and competition state', () => {
    const owners = new Set(SEED_CATALOG.artworks.map((artwork) => artwork.owner));
    for (const artist of SEED_CATALOG.artists) expect(owners).toContain(artist.username);

    expect(new Set(SEED_CATALOG.posts.map((post) => post.type))).toEqual(
      new Set(['news', 'announcement', 'event', 'competition', 'results']),
    );
    expect(SEED_CATALOG.competitions.map((item) => item.status).sort()).toEqual([
      'published',
      'results_published',
    ]);
  });

  it('keeps people fictional: reserved e-mail domain, under-18 profiles present', () => {
    for (const artist of SEED_CATALOG.artists) {
      expect(seedEmail(artist.username)).toMatch(new RegExp(`@${SEED_EMAIL_DOMAIN}$`));
    }
    expect(SEED_CATALOG.artists.some((artist) => artist.isMinor)).toBe(true);
    expect(SEED_CATALOG.artists.some((artist) => artist.platformRole === 'editor')).toBe(true);
  });
});

describe('validateCatalog', () => {
  const broken = (change: (catalog: SeedCatalog) => void) => {
    const catalog = structuredClone(SEED_CATALOG);
    change(catalog);
    return validateCatalog(catalog);
  };

  it('catches unknown owners and duplicate keys', () => {
    expect(
      broken((catalog) => {
        catalog.artworks[0]!.owner = 'yok.boyle';
        catalog.artworks.push(structuredClone(catalog.artworks[1]!));
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('unknown owner yok.boyle'),
        expect.stringContaining('duplicate artwork key'),
      ]),
    );
  });

  it('catches a post embedding a work that is not public', () => {
    const problems = broken((catalog) => {
      const hidden = catalog.artworks.find((artwork) => artwork.visibility !== 'public');
      catalog.posts[0]!.body.push({ artwork: hidden!.key }, { artwork: 'yok-1' });
    });
    expect(problems.filter((line) => line.includes('is not a public catalog work'))).toHaveLength(
      2,
    );
  });

  it('catches a club with two owners and a judge who entered', () => {
    const problems = broken((catalog) => {
      catalog.clubs[0]!.members[1]!.role = 'owner';
      const competition = catalog.competitions[0]!;
      competition.judges.push(competition.entries[0]!.user);
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('exactly one owner'),
        expect.stringContaining('is not a club owner or admin'),
        expect.stringContaining('entered'),
      ]),
    );
  });

  it("catches a minor's work in the public gallery and an entry in a disallowed medium", () => {
    const problems = broken((catalog) => {
      const minor = catalog.artists.find((artist) => artist.isMinor)!;
      catalog.artworks.find((artwork) => artwork.owner === minor.username)!.visibility = 'public';
      const competition = catalog.competitions[0]!;
      competition.allowedMedia = ['dijital'];
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining("a minor's work is public"),
        expect.stringContaining('not an allowed medium'),
      ]),
    );
  });

  it('chooses 8 public works of 8 artists for the wall, and catches a hidden choice', () => {
    const featured = SEED_CATALOG.artworks.filter((artwork) => artwork.featured === true);
    expect(featured).toHaveLength(8);
    expect(new Set(featured.map((artwork) => artwork.owner)).size).toBe(8);

    const problems = broken((catalog) => {
      catalog.artworks.find((artwork) => artwork.visibility === 'profile')!.featured = true;
    });
    expect(problems).toEqual([expect.stringContaining('a featured work must be public')]);
  });
});

describe('helpers', () => {
  it('turns day offsets into dates around now', () => {
    const now = new Date('2026-11-17T09:00:00Z');
    expect(seedDay(-2, now).toISOString()).toBe('2026-11-15T09:00:00.000Z');
    expect(seedDay(14, now).toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });

  it('writes paragraphs as a Tiptap document', () => {
    expect(toTiptapDoc(['Bir', 'İki'])).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Bir' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'İki' }] },
      ],
    });
  });

  it('writes embedded works found in the database, and leaves out the others', () => {
    const id = '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f70';
    const artworkId = (key: string) => (key === 'aic-1' ? id : undefined);
    expect(toTiptapDoc(['Bir', { artwork: 'aic-1' }, { artwork: 'aic-2' }], artworkId)).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Bir' }] },
        { type: 'artwork', attrs: { id } },
      ],
    });
  });
});
