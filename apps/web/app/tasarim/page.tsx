import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { ComponentShowcase } from './component-showcase';

// Development-only reference page (ROADMAP 3.7). For now it shows the base
// components; tokens, type scale, hangings and wall labels are added in 3.7.

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('designPage');
  return { title: t('title'), robots: { index: false, follow: false } };
}

export default async function DesignPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  const t = await getTranslations('designPage');

  return (
    <main className="mx-auto grid max-w-page gap-12 px-(--page-margin) py-12">
      <header className="grid gap-2">
        <h1 className="type-h1">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </header>
      <ComponentShowcase />
    </main>
  );
}
