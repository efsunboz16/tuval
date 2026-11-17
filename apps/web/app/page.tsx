import { BRAND } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ApiStatus } from '@/components/api-status';
import { Button } from '@/components/ui/button';

// Placeholder until the design system (Phase 3) and the real home page (Phase 5).
export default async function HomePage() {
  const t = await getTranslations('home');

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">{BRAND.name}</h1>
      <p className="text-lg">{t('lead')}</p>
      <p className="text-sm opacity-70">{t('underConstruction')}</p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/kayit">{t('signUp')}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/giris">{t('signIn')}</Link>
        </Button>
      </div>
      <ApiStatus />
    </main>
  );
}
