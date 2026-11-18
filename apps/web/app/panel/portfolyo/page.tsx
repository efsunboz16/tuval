import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { PortfolioSettings } from '@/components/panel/portfolio-settings';
import { loadOwnPortfolio } from '@/lib/panel';
import { portfolioPath } from '@/lib/paths';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panelPortfolio');
  return { title: t('title') };
}

// /panel/portfolyo (ROADMAP 4.8): wall, hanging, label style and blocks, with a live preview.
export default async function PanelPortfolioPage() {
  const t = await getTranslations('panelPortfolio');
  const { profile } = await requireSession('/panel/portfolyo');
  const portfolio = await loadOwnPortfolio();

  return (
    <>
      <div className="grid gap-2">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      <PortfolioSettings initial={portfolio.data} portfolioHref={portfolioPath(profile.username)} />
    </>
  );
}
