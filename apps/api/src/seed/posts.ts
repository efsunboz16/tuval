import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { postArtworkPlaceholder, SHORT_ID_ALPHABET, slugify } from '@tuval/shared';

import type { Db } from '../db/client';
import type { Logger } from '../lib/logger';
import { IMMUTABLE_CACHE, type Storage } from '../lib/storage';
import { postImageKey, sha8 } from '../lib/storage-keys';
import { processPostCover } from '../modules/media/image';
import { findProfileByUsername } from '../modules/profiles/repository';
import { findArtworkIdsBySeedKeys } from '../modules/artworks/repository';
import { findClubBySlug } from '../modules/clubs/repository';
import { findPostBySlug, insertPost, updatePostById } from '../modules/posts/repository';
import { readManifest, SEED_ASSETS_DIR } from './assets';
import {
  seedDay,
  toTiptapDoc,
  type ArtworkIdOf,
  type SeedPost,
  type SeedPostBlock,
} from './catalog';

/**
 * Writes the catalog's posts: platform editorials (ROADMAP 5.1) and, once `seedClubs` has
 * run, club posts (ROADMAP 6.2). Idempotent: a post's slug comes from its catalog key, and
 * a post that is already there is kept. Its cover is the catalog artwork's file, cropped
 * like a cover.
 */

export interface SeedPostsOptions {
  posts: SeedPost[];
  storage: Storage;
  logger: Logger;
  /** Holds manifest.json; defaults to seed/assets/. */
  dir?: string;
  now?: Date;
}

export interface SeedPostsResult {
  created: string[];
  existing: string[];
  /** Club posts whose club is not in this database (run the club seeder first). */
  noClub: string[];
  /** The author is not in this database. */
  noAuthor: string[];
  /** Written without a cover: its artwork's file was not downloaded. */
  noCover: string[];
}

/** The same short id for the same key, run after run (unlike shortId()). */
export function seedPostSlug(post: Pick<SeedPost, 'key' | 'title'>): string {
  const digest = createHash('sha256').update(`post:${post.key}`).digest();
  const id = Array.from(digest.subarray(0, 4), (byte) => SHORT_ID_ALPHABET[byte % 31]).join('');
  return `${slugify(post.title)}-${id}`;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * What the editor's server-side render makes of a post body (ROADMAP 6.5): paragraphs,
 * and a placeholder for each embedded work found in this database.
 */
export function bodyToHtml(
  body: SeedPostBlock[],
  artworkId: ArtworkIdOf = () => undefined,
): string {
  return body
    .map((block) => {
      if (typeof block === 'string') return `<p>${escapeHtml(block)}</p>`;
      const id = artworkId(block.artwork);
      return id ? postArtworkPlaceholder(id) : '';
    })
    .join('');
}

export async function seedPosts(db: Db, options: SeedPostsOptions): Promise<SeedPostsResult> {
  const { storage, logger } = options;
  const dir = options.dir ?? SEED_ASSETS_DIR;
  const now = options.now ?? new Date();
  const manifest = await readManifest(dir);
  const result: SeedPostsResult = {
    created: [],
    existing: [],
    noClub: [],
    noAuthor: [],
    noCover: [],
  };

  async function addCover(postId: string, post: SeedPost): Promise<void> {
    if (!post.coverArtwork) return;
    const entry = manifest.artworks[post.coverArtwork];
    if (!entry) {
      result.noCover.push(post.key);
      logger.warn({ post: post.key, artwork: post.coverArtwork }, 'cover file not downloaded');
      return;
    }
    const cover = await processPostCover(await readFile(path.join(dir, entry.file)));
    const key = postImageKey(postId, sha8(cover));
    await storage.put({
      bucket: 'public',
      key,
      body: cover,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE,
    });
    await updatePostById(db, postId, { coverKey: key });
  }

  for (const post of options.posts) {
    let clubId: string | null = null;
    if (post.club !== null) {
      const club = await findClubBySlug(db, post.club);
      if (!club) {
        result.noClub.push(post.key);
        continue;
      }
      clubId = club.id;
    }
    const slug = seedPostSlug(post);
    const found = await findPostBySlug(db, slug);
    if (found) {
      // An earlier run stopped between the row and its cover: finish the cover.
      if (found.coverKey === null) await addCover(found.id, post);
      result.existing.push(post.key);
      continue;
    }
    const author = await findProfileByUsername(db, post.author);
    const embedded = post.body.flatMap((block) =>
      typeof block === 'string' ? [] : [block.artwork],
    );
    const ids = await findArtworkIdsBySeedKeys(db, embedded);
    const artworkId: ArtworkIdOf = (key) => ids.get(key);
    if (!author) {
      result.noAuthor.push(post.key);
      continue;
    }

    const at = seedDay(post.publishDay, now);
    const published = post.status === 'published';
    const row = await insertPost(db, {
      clubId,
      authorId: author.userId,
      type: post.type,
      title: post.title,
      slug,
      excerpt: post.excerpt,
      content: toTiptapDoc(post.body, artworkId),
      contentHtml: bodyToHtml(post.body, artworkId),
      visibility: post.visibility,
      status: post.status,
      publishAt: published ? null : at,
      publishedAt: published ? at : null,
      featuredAt: published && post.featured ? at : null,
      eventStartsAt: post.event ? seedDay(post.event.startsDay, now) : null,
      eventEndsAt: post.event ? seedDay(post.event.endsDay, now) : null,
      eventLocation: post.event?.location ?? null,
    });

    await addCover(row.id, post);
    result.created.push(post.key);
  }
  return result;
}
