import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Lightbox } from '@/components/art/lightbox';
import { LineHang } from '@/components/art/line-hang';
import { WallLabel } from '@/components/art/wall-label';
import { FeatureToggle } from '@/components/admin/feature-toggle';
import { LikeButton } from '@/components/artwork/like-button';
import { ReportButton } from '@/components/reports/report-button';
import { ShareButton } from '@/components/share-button';
import { artworkTransitionName, SharedElement } from '@/components/shell/shared-element';
import { WallSurface } from '@/components/shell/wall-surface';
import { Badge } from '@/components/ui/badge';
import { canFeature } from '@/lib/admin';
import { loadArtwork } from '@/lib/artwork';
import { getArtworkText } from '@/lib/artwork-text';
import { competitionPath } from '@/lib/competition-paths';
import { liveEventPath } from '@/lib/live-event-paths';
import { tagHref } from '@/lib/explore';
import { artworkPath, portfolioPath, signInPathFor } from '@/lib/paths';
import { loadPortfolioArtworks } from '@/lib/portfolio';
import { getSession } from '@/lib/session';
import { artworkJsonLd, serializeJsonLd } from '@/lib/structured-data';

// Reached as /@username/slug (see proxy.ts). The artwork detail page (ROADMAP 4.7): the work
// large on a ground taken from its own colour, its label, and the artist's other works.

/** How many of the artist's other works the strip under the work shows. */
const MORE_WORKS = 12;

type Params = PageProps<'/u/[username]/[slug]'>;

async function load({ params }: Params) {
  const { username, slug } = await params;
  return loadArtwork(decodeURIComponent(username), decodeURIComponent(slug));
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const artwork = await load(props);
  if (!artwork) return {};
  const t = await getTranslations('artworkPage');
  const text = await getArtworkText();
  const artist = text.artistName(artwork);
  const title = `${artwork.title}, ${artist}`;
  const description =
    artwork.description?.slice(0, 200) ??
    t('metaDescription', { title: artwork.title, artist, technique: text.technique(artwork) });
  const canonical = artworkPath(artwork.artist.username, artwork.slug);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      url: canonical,
      title,
      description,
      ...(artwork.ogImageUrl
        ? {
            images: [{ url: artwork.ogImageUrl, width: 1200, height: 630, alt: text.alt(artwork) }],
          }
        : {}),
    },
    twitter: {
      card: artwork.ogImageUrl ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(artwork.ogImageUrl ? { images: [artwork.ogImageUrl] } : {}),
    },
    ...(artwork.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function ArtworkPage(props: Params) {
  const { username, slug } = await props.params;
  const artwork = await load(props);
  if (!artwork) notFound();
  // An old title in the link: move to the current address.
  const path = artworkPath(artwork.artist.username, artwork.slug);
  if (
    decodeURIComponent(slug) !== artwork.slug ||
    decodeURIComponent(username) !== artwork.artist.username
  ) {
    permanentRedirect(path);
  }

  const tCompetitions = await getTranslations('competitions');
  const tLiveEvents = await getTranslations('liveEvents');
  const t = await getTranslations('artworkPage');
  const text = await getArtworkText();
  const session = await getSession();
  const artist = text.artistName(artwork);
  const others = (await loadPortfolioArtworks(artwork.artist.username))
    .filter((other) => other.id !== artwork.id)
    .slice(0, MORE_WORKS);
  const { aspectRatio } = artwork.image;

  const picture = (
    <ArtworkImage
      image={artwork.image}
      alt={text.alt(artwork)}
      sizes="(min-width: 1024px) 62vw, 100vw"
      priority
      className="mx-auto"
      // As large as fits: the column's width, or 80 % of the screen's height.
      style={{ width: `min(100%, ${(80 * aspectRatio).toFixed(2)}vh)` }}
    />
  );

  return (
    // The ground is the work's own air, toned down (DESIGN.md §2.4); gesso until processed.
    <WallSurface {...(artwork.wallTint ? { tint: artwork.wallTint } : { wall: 'gesso' as const })}>
      {artwork.noindex ? null : (
        <script
          type="application/ld+json"
          // Built from our own data and escaped for a script element (lib/structured-data.ts).
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(artworkJsonLd(artwork, text)) }}
        />
      )}
      <article className="grid grid-cols-[minmax(0,1fr)] gap-10 pb-16">
        <div className="mx-auto flex w-full max-w-page flex-wrap items-center justify-between gap-4 px-(--page-margin) pt-6">
          <Link
            href={portfolioPath(artwork.artist.username)}
            className="type-label underline-offset-4 hover:underline"
          >
            <span aria-hidden>← </span>
            {t('back', { name: artist })}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <LikeButton
              artworkId={artwork.id}
              initialLiked={artwork.likedByMe}
              initialCount={artwork.likeCount}
              isOwner={artwork.isOwner}
              signInHref={session ? null : signInPathFor(path)}
            />
            <ShareButton title={`${artwork.title}, ${artist}`} />
            {canFeature(session) ? (
              <FeatureToggle type="artwork" id={artwork.id} featured={artwork.featured} />
            ) : null}
            {artwork.isOwner ? null : (
              <ReportButton
                targetType="artwork"
                targetRef={artwork.id}
                signInHref={session ? null : signInPathFor(path)}
              />
            )}
          </div>
        </div>

        <div className="mx-auto grid w-full max-w-page items-start gap-8 px-(--page-margin) lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-12">
          <SharedElement name={artworkTransitionName(artwork.id)}>
            <Lightbox
              image={artwork.image}
              alt={text.alt(artwork)}
              title={artwork.title}
              artist={artist}
            >
              {picture}
            </Lightbox>
          </SharedElement>

          <div className="grid content-start gap-8 lg:sticky lg:top-24">
            <h1 className="sr-only">{`${artwork.title}, ${artist}`}</h1>
            <WallLabel
              artwork={artwork}
              variant="kunye"
              linkArtist
              badges={
                artwork.awards.length > 0 || artwork.liveEvent
                  ? [
                      ...artwork.awards.map((award) => (
                        <Badge key={award.competitionSlug} variant="strong" asChild>
                          <Link href={competitionPath(award.competitionSlug)}>
                            {tCompetitions('award', {
                              competition: award.competitionTitle,
                              award: award.award,
                            })}
                          </Link>
                        </Badge>
                      )),
                      // The live event it was sent to, with its place among the first five.
                      ...(artwork.liveEvent
                        ? [
                            <Badge
                              key={`live-${artwork.liveEvent.slug}`}
                              variant={artwork.liveEvent.rank ? 'strong' : 'outline'}
                              asChild
                            >
                              <Link href={liveEventPath(artwork.liveEvent.slug)}>
                                {artwork.liveEvent.rank
                                  ? tLiveEvents('badgePlace', {
                                      title: artwork.liveEvent.title,
                                      rank: artwork.liveEvent.rank,
                                    })
                                  : tLiveEvents('badge', { title: artwork.liveEvent.title })}
                              </Link>
                            </Badge>,
                          ]
                        : []),
                    ]
                  : undefined
              }
            />
            {artwork.description ? (
              <section className="grid gap-2">
                <h2 className="type-label text-muted-foreground">{t('description')}</h2>
                <p className="type-prose max-w-[60ch] whitespace-pre-line">{artwork.description}</p>
              </section>
            ) : null}
            {artwork.tags.length > 0 ? (
              <section className="grid gap-2">
                <h2 className="type-label text-muted-foreground">{t('tags')}</h2>
                <ul className="flex flex-wrap gap-2">
                  {artwork.tags.map((tag) => (
                    <li key={tag}>
                      <Badge asChild variant="outline">
                        <Link href={tagHref(tag)}>{tag}</Link>
                      </Badge>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        </div>

        {others.length > 0 ? (
          <section
            aria-labelledby="more-works"
            className="grid grid-cols-[minmax(0,1fr)] gap-6 pt-8"
          >
            <h2 id="more-works" className="mx-auto w-full max-w-page px-(--page-margin) type-h3">
              {t('more')}
            </h2>
            {/* A straight eye line: on this page only the moments in DESIGN.md §7.2 (2, 3, 5). */}
            <LineHang
              artworks={others}
              label="minimal"
              hrefFor={(other) => artworkPath(other.artist.username, other.slug)}
            />
          </section>
        ) : null}
      </article>
    </WallSurface>
  );
}
