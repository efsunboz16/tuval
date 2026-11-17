import { BRAND } from '@tuval/shared';
import { getTranslations } from 'next-intl/server';

import { ApiStatus } from '@/components/api-status';
import { SmoothScroll } from '@/components/shell/smooth-scroll';

// Placeholder until the real home page (Phase 5).
export default async function HomePage() {
  const t = await getTranslations('home');

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 px-(--page-margin) py-16">
      {/* One of the pages Lenis is allowed on (DESIGN.md §7.2-6). */}
      <SmoothScroll />
      <h1 className="type-h1">{BRAND.name}</h1>
      <p className="type-prose">{t('lead')}</p>
      <p className="type-label-info text-muted-foreground">{t('underConstruction')}</p>
      <ApiStatus />
    </div>
  );
}
