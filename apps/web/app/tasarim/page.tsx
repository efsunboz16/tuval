import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { devPagesEnabled } from '@/lib/dev-pages';

import { ArtShowcase } from './art-showcase';
import { ComponentShowcase } from './component-showcase';

// Development-only reference page (ROADMAP 3.7). Base components (3.3) and art
// components (3.5) for now; tokens and the type scale are added in 3.7.

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('designPage');
  return { title: t('title'), robots: { index: false, follow: false } };
}

export default async function DesignPage() {
  if (!devPagesEnabled()) notFound();
  const t = await getTranslations('designPage');

  return (
    <main className="grid gap-12 pb-24">
      <div className="mx-auto grid w-full max-w-page gap-12 px-(--page-margin) pt-12">
        <header className="grid gap-2">
          <h1 className="type-h1">{t('title')}</h1>
          <p className="text-muted-foreground">{t('intro')}</p>
        </header>
        <ComponentShowcase />
      </div>
      <ArtShowcase />
    </main>
  );
}
