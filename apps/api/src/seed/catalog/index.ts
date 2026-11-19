import { POST_ARTWORK_NODE } from '@tuval/shared';
import { z } from 'zod';

import { SEED_ARTISTS } from './artists';
import { SEED_ARTWORKS } from './artworks';
import { SEED_CLUBS } from './clubs';
import { SEED_COMPETITIONS } from './competitions';
import { SEED_POSTS } from './posts';
import {
  seedArtistSchema,
  seedArtworkSchema,
  seedClubSchema,
  seedCompetitionSchema,
  seedPostSchema,
  type SeedArtist,
  type SeedArtwork,
  type SeedClub,
  type SeedCompetition,
  type SeedPost,
  type SeedPostBlock,
} from './schema';

export { seedEmail } from './artists';
export * from './schema';

export interface SeedCatalog {
  artists: SeedArtist[];
  artworks: SeedArtwork[];
  clubs: SeedClub[];
  posts: SeedPost[];
  competitions: SeedCompetition[];
}

export const SEED_CATALOG: SeedCatalog = {
  artists: SEED_ARTISTS,
  artworks: SEED_ARTWORKS,
  clubs: SEED_CLUBS,
  posts: SEED_POSTS,
  competitions: SEED_COMPETITIONS,
};

/** The sizes ROADMAP 3.6 asks for. */
export const SEED_COUNTS = {
  artworks: { min: 40, max: 60 },
  artists: 12,
  clubs: 4,
  /** 10 from ROADMAP 3.6, plus 2 editorials for the magazine pages (5.5). */
  posts: 12,
  competitions: 2,
} as const;

const MANAGING_ROLES = new Set(['owner', 'admin']);
const POSTING_ROLES = new Set(['owner', 'admin', 'editor']);

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  return [...new Set(values.filter((value) => seen.has(value) || !seen.add(value)))];
}

/**
 * Checks the catalog the way the database and the service rules will once the
 * tables exist: shapes, references between records, club roles and competition
 * rules. Returns one line per problem; empty means the catalog is consistent.
 */
export function validateCatalog(catalog: SeedCatalog): string[] {
  const problems: string[] = [];
  const check = (condition: boolean, message: string) => {
    if (!condition) problems.push(message);
  };

  const shapes: [string, z.ZodType, unknown[]][] = [
    ['artist', seedArtistSchema, catalog.artists],
    ['artwork', seedArtworkSchema, catalog.artworks],
    ['club', seedClubSchema, catalog.clubs],
    ['post', seedPostSchema, catalog.posts],
    ['competition', seedCompetitionSchema, catalog.competitions],
  ];
  for (const [kind, schema, records] of shapes) {
    records.forEach((record, index) => {
      const result = schema.safeParse(record);
      if (!result.success) problems.push(`${kind} #${index}: ${z.prettifyError(result.error)}`);
    });
  }

  for (const [kind, values] of [
    ['username', catalog.artists.map((artist) => artist.username)],
    ['artwork key', catalog.artworks.map((artwork) => artwork.key)],
    ['club slug', catalog.clubs.map((club) => club.slug)],
    ['post key', catalog.posts.map((post) => post.key)],
    ['competition key', catalog.competitions.map((competition) => competition.key)],
  ] as const) {
    for (const value of duplicates(values)) problems.push(`duplicate ${kind}: ${value}`);
  }

  const artists = new Map(catalog.artists.map((artist) => [artist.username, artist]));
  const artworks = new Map(catalog.artworks.map((artwork) => [artwork.key, artwork]));
  const clubs = new Map(catalog.clubs.map((club) => [club.slug, club]));
  const competitions = new Map(catalog.competitions.map((item) => [item.key, item]));
  const roleIn = (slug: string, username: string) =>
    clubs.get(slug)?.members.find((member) => member.username === username)?.role;
  const coverExists = (owner: string, key: string | null) =>
    check(key === null || artworks.has(key), `${owner}: unknown cover artwork ${key}`);

  for (const artwork of catalog.artworks) {
    check(artists.has(artwork.owner), `${artwork.key}: unknown owner ${artwork.owner}`);
    check(
      artwork.key === `${artwork.source.museum}-${artwork.source.objectId}`,
      `${artwork.key}: key does not match its source`,
    );
    // Under-18 work never goes to the public gallery from the seed.
    if (artists.get(artwork.owner)?.isMinor) {
      check(artwork.visibility !== 'public', `${artwork.key}: a minor's work is public`);
    }
    // The wall shows public works only; a choice the wall cannot show is a mistake.
    if (artwork.featured === true) {
      check(artwork.visibility === 'public', `${artwork.key}: a featured work must be public`);
    }
  }
  check(
    !catalog.artworks.some((artwork) => artwork.featured === true) ||
      catalog.artists.some((artist) => artist.platformRole === 'editor'),
    'featured works need a platform editor to have chosen them',
  );

  for (const club of catalog.clubs) {
    const owners = club.members.filter((member) => member.role === 'owner');
    check(owners.length === 1, `${club.slug}: needs exactly one owner, has ${owners.length}`);
    for (const username of duplicates(club.members.map((member) => member.username))) {
      problems.push(`${club.slug}: ${username} is listed twice`);
    }
    for (const member of club.members) {
      check(artists.has(member.username), `${club.slug}: unknown member ${member.username}`);
    }
    coverExists(club.slug, club.coverArtwork);
  }

  for (const post of catalog.posts) {
    const author = artists.get(post.author);
    check(author !== undefined, `${post.key}: unknown author ${post.author}`);
    if (post.club === null) {
      check(
        author?.platformRole === 'editor' || author?.platformRole === 'admin',
        `${post.key}: platform posts need a platform editor`,
      );
      check(post.visibility === 'public', `${post.key}: platform posts are public`);
    } else {
      check(clubs.has(post.club), `${post.key}: unknown club ${post.club}`);
      check(
        POSTING_ROLES.has(roleIn(post.club, post.author) ?? ''),
        `${post.key}: ${post.author} may not post in ${post.club}`,
      );
    }
    check(
      (post.status === 'scheduled') === post.publishDay > 0,
      `${post.key}: scheduled posts lie ahead, published ones behind`,
    );
    const presentsCompetition = post.type === 'competition' || post.type === 'results';
    check(
      presentsCompetition === (post.competition !== null),
      `${post.key}: only competition and results posts name a competition`,
    );
    if (post.competition !== null) {
      const competition = competitions.get(post.competition);
      check(competition !== undefined, `${post.key}: unknown competition ${post.competition}`);
      check(competition?.club === post.club, `${post.key}: competition belongs to another club`);
      if (post.type === 'results') {
        check(
          competition?.status === 'results_published',
          `${post.key}: results for a competition without results`,
        );
      }
    }
    check((post.type === 'event') === (post.event !== null), `${post.key}: event dates`);
    if (post.event) {
      check(post.event.startsDay <= post.event.endsDay, `${post.key}: event ends before it starts`);
    }
    coverExists(post.key, post.coverArtwork);
    for (const block of post.body) {
      if (typeof block === 'string') continue;
      // Embeds show only works in the public gallery.
      check(
        artworks.get(block.artwork)?.visibility === 'public',
        `${post.key}: embedded ${block.artwork} is not a public catalog work`,
      );
    }
  }

  for (const competition of catalog.competitions) {
    const { key } = competition;
    check(clubs.has(competition.club), `${key}: unknown club ${competition.club}`);
    check(competition.startsDay < competition.deadlineDay, `${key}: deadline before start`);
    if (competition.resultsDay !== null) {
      check(competition.deadlineDay <= competition.resultsDay, `${key}: results before deadline`);
    }
    if (competition.status === 'results_published') {
      check(
        competition.resultsDay !== null && competition.resultsDay <= 0,
        `${key}: published results must be in the past`,
      );
    }
    if (competition.status === 'published') {
      check(competition.deadlineDay > 0, `${key}: an open competition's deadline is ahead`);
    }
    for (const judge of competition.judges) {
      check(
        MANAGING_ROLES.has(roleIn(competition.club, judge) ?? ''),
        `${key}: judge ${judge} is not a club owner or admin`,
      );
    }

    const ranks = competition.entries.flatMap((entry) => (entry.rank === null ? [] : [entry.rank]));
    check(new Set(ranks).size === ranks.length, `${key}: two entries share a rank`);
    if (competition.status !== 'results_published') {
      check(ranks.length === 0, `${key}: ranks before results`);
    }
    for (const artworkKey of duplicates(competition.entries.map((entry) => entry.artwork))) {
      problems.push(`${key}: ${artworkKey} entered twice`);
    }

    const perUser = new Map<string, number>();
    for (const entry of competition.entries) {
      const artwork = artworks.get(entry.artwork);
      const role = roleIn(competition.club, entry.user);
      perUser.set(entry.user, (perUser.get(entry.user) ?? 0) + 1);
      check(artwork !== undefined, `${key}: unknown artwork ${entry.artwork}`);
      check(artwork?.owner === entry.user, `${key}: ${entry.artwork} is not ${entry.user}'s`);
      check(artwork?.visibility !== 'private', `${key}: ${entry.artwork} is private`);
      check(!competition.judges.includes(entry.user), `${key}: judge ${entry.user} entered`);
      if (competition.eligibility === 'club_members') {
        check(role !== undefined, `${key}: ${entry.user} is not a club member`);
      }
      if (!competition.adminsCanEnter) {
        check(!MANAGING_ROLES.has(role ?? ''), `${key}: club admin ${entry.user} entered`);
      }
      if (competition.allowedMedia && artwork) {
        check(
          competition.allowedMedia.includes(artwork.medium),
          `${key}: ${entry.artwork} is ${artwork.medium}, not an allowed medium`,
        );
      }
    }
    for (const [user, count] of perUser) {
      check(count <= competition.maxEntriesPerUser, `${key}: ${user} has too many entries`);
    }
    coverExists(key, competition.coverArtwork);
  }

  return problems;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A catalog day offset as a date, relative to `now` (when the seed runs). */
export function seedDay(offset: number, now: Date): Date {
  return new Date(now.getTime() + offset * DAY_MS);
}

/** Finds the database id of a catalog work; an embed whose work is missing is left out. */
export type ArtworkIdOf = (key: string) => string | undefined;

/** Tiptap JSON for a post body: what the post editor would have saved. */
export function toTiptapDoc(body: SeedPostBlock[], artworkId: ArtworkIdOf = () => undefined) {
  return {
    type: 'doc',
    content: body.flatMap((block): Record<string, unknown>[] => {
      if (typeof block === 'string') {
        return [{ type: 'paragraph', content: [{ type: 'text', text: block }] }];
      }
      const id = artworkId(block.artwork);
      return id ? [{ type: POST_ARTWORK_NODE, attrs: { id } }] : [];
    }),
  };
}
