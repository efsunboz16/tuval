import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { PortfolioView } from '@/components/portfolio/portfolio-view';
import { WallSurface } from '@/components/shell/wall-surface';
import { decodePortfolioPreview } from '@tuval/shared';
import { artworkPath } from '@/lib/paths';
import { loadPortfolioArtworks, loadProfile } from '@/lib/portfolio';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panelPortfolio.preview');
  return { title: t('title'), robots: { index: false, follow: false } };
}

/**
 * The panel's live preview (ROADMAP 4.8), shown in a frame on /panel/portfolyo: the
 * signed-in owner's own portfolio with unsaved settings from `?veri=`. Only ever the
 * viewer's own profile and works, so nothing here can show someone else's page.
 * The one route allowed in a frame, and only on this site (next.config.ts).
 */
export default async function PortfolioPreviewPage({
  searchParams,
}: PageProps<'/onizleme/portfolyo'>) {
  const me = await requireSession('/panel/portfolyo');
  const profile = await loadProfile(me.profile.username);
  if (!profile) notFound();

  const { veri } = await searchParams;
  const data =
    decodePortfolioPreview(typeof veri === 'string' ? veri : undefined) ?? profile.portfolio;
  const artworks = await loadPortfolioArtworks(profile.username);
  const context = {
    profile: { ...profile, wall: data.root.props.wall, portfolio: data },
    artworks,
    settings: data.root.props,
    hrefFor: (artwork: { slug: string }) => artworkPath(profile.username, artwork.slug),
  };

  return (
    <WallSurface wall={data.root.props.wall}>
      <main className="min-h-dvh">
        <PortfolioView blocks={data.content} context={context} />
      </main>
    </WallSurface>
  );
}
