import { BRAND } from '@tuval/shared';
import { getTranslations } from 'next-intl/server';

import { ApiStatus } from '@/components/api-status';
import { SiteHeader } from '@/components/site-header';

// Placeholder until the design system (Phase 3) and the real home page (Phase 5).
export default async function HomePage() {
  const t = await getTranslations('home');

  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-16">
        <h1 className="text-4xl font-semibold tracking-tight">{BRAND.name}</h1>
        <p className="text-lg">{t('lead')}</p>
        <p className="text-sm opacity-70">{t('underConstruction')}</p>
        <ApiStatus />
      </main>
    </>
  );
}
