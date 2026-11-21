import { BRAND } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { AppDownload } from '@/components/upload/app-download';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('appPage');
  return { title: t('title', { brand: BRAND.name }) };
}

// /uygulama: what the app is for and where it comes from (footer, "Eser ekle" dialog).
export default async function AppPage() {
  const t = await getTranslations('appPage');

  return (
    <div className="mx-auto grid w-full max-w-xl content-start gap-6 px-(--page-margin) py-12 lg:py-16">
      <h1 className="type-h2">{t('title', { brand: BRAND.name })}</h1>
      <p className="type-body">{t('lead')}</p>
      <AppDownload />
      <p>
        <Link href="/" className="underline underline-offset-4">
          {t('home')}
        </Link>
      </p>
    </div>
  );
}
