import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { PortfolioView } from '@/components/portfolio/portfolio-view';
import { ReportButton } from '@/components/reports/report-button';
import { Button } from '@/components/ui/button';
import { AddArtworkButton } from '@/components/upload/add-artwork-dialog';
import { WallSurface } from '@/components/shell/wall-surface';
import { getArtworkText } from '@/lib/artwork-text';
import { artworkPath, portfolioPath, signInPathFor } from '@/lib/paths';
import { loadPortfolioArtworks, loadProfile } from '@/lib/portfolio';
import { getSession } from '@/lib/session';
import { portfolioJsonLd, serializeJsonLd } from '@/lib/structured-data';

// Reached as /@username (see proxy.ts). The portfolio (ROADMAP 4.6): stored blocks rendered
// through the block registry, on the owner's wall colour, in their hanging.

export async function generateMetadata({ params }: PageProps<'/u/[username]'>): Promise<Metadata> {
  const { username } = await params;
  const profile = await loadProfile(decodeURIComponent(username));
  if (!profile) return {};

  const t = await getTranslations('portfolio');
  const artworks = await loadPortfolioArtworks(profile.username);
  const name = `${profile.firstName} ${profile.lastName}`.trim();
  const description = profile.title
    ? t('metaDescriptionWithTitle', { title: profile.title, name, count: artworks.length })
    : t('metaDescription', { name, count: artworks.length });
  const image = profile.ogImageUrl ?? profile.avatarUrl;
  const canonical = portfolioPath(profile.username);

  return {
    title: name,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'profile',
      url: canonical,
      title: name,
      description,
      firstName: profile.firstName,
      lastName: profile.lastName,
      username: profile.username,
      ...(image ? { images: [{ url: image, alt: name }] } : {}),
    },
    twitter: {
      card: profile.ogImageUrl ? 'summary_large_image' : 'summary',
      title: name,
      description,
      ...(image ? { images: [image] } : {}),
    },
    ...(profile.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function PortfolioPage({ params }: PageProps<'/u/[username]'>) {
  const { username } = await params;
  const profile = await loadProfile(decodeURIComponent(username));
  if (!profile) notFound();

  const artworks = await loadPortfolioArtworks(profile.username);
  const text = await getArtworkText();
  const session = await getSession();
  const t = await getTranslations('portfolio');
  const path = portfolioPath(profile.username);
  const context = {
    profile,
    artworks,
    settings: profile.portfolio.root.props,
    hrefFor: (artwork: { slug: string }) => artworkPath(profile.username, artwork.slug),
  };

  return (
    // The portfolio is the artist's room: the page takes their wall colour.
    <WallSurface wall={profile.wall}>
      {profile.noindex ? null : (
        <script
          type="application/ld+json"
          // Built from our own data and escaped for a script element (lib/structured-data.ts).
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(portfolioJsonLd(profile, artworks, text)),
          }}
        />
      )}
      <PortfolioView blocks={profile.portfolio.content} context={context} />
      {profile.isOwner ? (
        // The owner's own page (DESIGN.md §5.3): edit it, or add works from the phone.
        // Sticky, not fixed: it rides the bottom edge through the portfolio and parks at its
        // end, so it never covers the footer.
        <div
          role="group"
          aria-label={t('ownerActions')}
          className="sticky bottom-4 z-40 mx-auto flex w-full max-w-page justify-end gap-2 px-(--page-margin) py-4"
        >
          <Button asChild variant="secondary">
            <Link href="/panel/portfolyo">{t('editPage')}</Link>
          </Button>
          <AddArtworkButton />
        </div>
      ) : null}
      {session?.profile.username === profile.username ? null : (
        <div className="mx-auto flex w-full max-w-page justify-end px-(--page-margin) pb-8">
          <ReportButton
            targetType="user"
            targetRef={profile.username}
            signInHref={session ? null : signInPathFor(path)}
          />
        </div>
      )}
    </WallSurface>
  );
}
