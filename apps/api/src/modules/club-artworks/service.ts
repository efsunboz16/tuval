import {
  CLUB_ARTWORKS_PAGE_SIZE,
  CLUB_ARTWORKS_PER_MEMBER,
  type AddClubArtworkInput,
  type ClubArtworkCandidates,
  type ClubArtworksPage,
  type ClubArtworksQuery,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { assertCan, can } from '../../lib/permissions';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { findArtworkById } from '../artworks/repository';
import { toSummaries } from '../artworks/service';
import { findProfileByUserId } from '../profiles/repository';
import { clubFor, visibleClub } from '../clubs/service';
import {
  addClubArtwork as insertClubArtwork,
  countMemberWorks,
  findClubArtwork,
  listCandidates,
  listClubGallery,
  removeClubArtwork as deleteClubArtwork,
} from './repository';

/**
 * A club's gallery (ROADMAP 6.6, ARCHITECTURE.md §5.6): members put in their own works
 * (`club.gallery.add`) and take them out; the club's admins and owner may take anyone's
 * out (`club.gallery.moderate`). Whoever sees the club sees its gallery.
 */

/** Only the club's page shows the gallery; its directory and the magazine do not change. */
const notifyClub = (revalidator: Revalidator, slug: string) =>
  revalidator.notify({ type: 'club', slug, listed: false });

/** GET /clubs/:slug/artworks */
export async function listClubArtworks(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
  query: ClubArtworksQuery,
): Promise<ClubArtworksPage> {
  const { club, resource } = await visibleClub(db, actor, slug);
  const { rows, total } = await listClubGallery(
    db,
    club.id,
    (query.page - 1) * CLUB_ARTWORKS_PAGE_SIZE,
    CLUB_ARTWORKS_PAGE_SIZE,
  );
  const summaries = await toSummaries(
    db,
    storage,
    rows.map((row) => ({
      artwork: row.artwork,
      artist: { username: row.username, firstName: row.firstName, lastName: row.lastName },
    })),
  );
  const rowOf = new Map(rows.map((row) => [row.artwork.id, row]));
  const moderates = actor !== null && can(actor, 'club.gallery.moderate', resource);
  return {
    items: summaries.flatMap((artwork) => {
      const row = rowOf.get(artwork.id);
      if (!row) return [];
      return [
        {
          artwork,
          addedAt: row.addedAt.toISOString(),
          removable: moderates || row.artwork.ownerId === actor?.userId,
        },
      ];
    }),
    page: query.page,
    pageCount: Math.ceil(total / CLUB_ARTWORKS_PAGE_SIZE),
  };
}

/** GET /clubs/:slug/artworks/candidates: the member's own works, and which are in. */
export async function listClubArtworkCandidates(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
): Promise<ClubArtworkCandidates> {
  const { club, actor: member } = await clubFor(db, actor, slug, 'club.gallery.add');
  const profile = await findProfileByUserId(db, member.userId);
  if (!profile) return { items: [] };
  const rows = await listCandidates(db, club.id, member.userId);
  const artist = {
    username: profile.username,
    firstName: profile.firstName,
    lastName: profile.lastName,
  };
  const summaries = await toSummaries(
    db,
    storage,
    rows.map((row) => ({ artwork: row.artwork, artist })),
  );
  const added = new Map(rows.map((row) => [row.artwork.id, row.added]));
  return {
    items: summaries.map((artwork) => ({ artwork, added: added.get(artwork.id) ?? false })),
  };
}

/** POST /clubs/:slug/artworks: one's own finished, shown work. */
export async function addClubArtwork(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
  input: AddClubArtworkInput,
  now = new Date(),
): Promise<void> {
  const { club, actor: member } = await clubFor(db, actor, slug, 'club.gallery.add');
  const artwork = await findArtworkById(db, input.artworkId);
  // Someone else's work, or one still private: the same answer, so nothing leaks.
  if (
    !artwork ||
    artwork.ownerId !== member.userId ||
    artwork.status !== 'ready' ||
    artwork.visibility === 'private' ||
    artwork.deletedAt !== null
  ) {
    throw new AppError('CLUB_ARTWORK_NOT_ELIGIBLE', 'Only your own finished, shown work goes in');
  }
  if ((await findClubArtwork(db, club.id, artwork.id)) === undefined) {
    if ((await countMemberWorks(db, club.id, member.userId)) >= CLUB_ARTWORKS_PER_MEMBER) {
      throw new AppError(
        'CLUB_ARTWORK_LIMIT',
        'You already have the most works this gallery takes',
        {
          max: CLUB_ARTWORKS_PER_MEMBER,
        },
      );
    }
    await insertClubArtwork(db, {
      clubId: club.id,
      artworkId: artwork.id,
      addedBy: member.userId,
      addedAt: now,
    });
    notifyClub(revalidator, club.slug);
  }
}

/**
 * DELETE /clubs/:slug/artworks/:artworkId: the work's artist may always take it out, even
 * after leaving; the club's admins and owner may take out anyone's.
 */
export async function removeClubArtwork(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
  artworkId: string,
): Promise<void> {
  const { club, resource } = await visibleClub(db, actor, slug);
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  const row = await findClubArtwork(db, club.id, artworkId);
  if (!row) throw new AppError('NOT_FOUND', 'This work is not in the gallery');
  if (row.ownerId !== actor.userId) assertCan(actor, 'club.gallery.moderate', resource);
  await deleteClubArtwork(db, club.id, artworkId);
  notifyClub(revalidator, club.slug);
}
