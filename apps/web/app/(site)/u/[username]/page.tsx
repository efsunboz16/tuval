import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { PortfolioView } from '@/components/portfolio/portfolio-view';
import { WallSurface } from '@/components/shell/wall-surface';
import { getArtworkText } from '@/lib/artwork-text';
import { artworkPath, portfolioPath } from '@/lib/paths';
import { loadPortfolioArtworks, loadProfile } from '@/lib/portfolio';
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
    </WallSurface>
  );
}
