import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { devPagesEnabled } from '@/lib/dev-pages';

import { ArtShowcase } from './art-showcase';
import { ComponentShowcase } from './component-showcase';
import { TOKEN_SECTIONS, TokenShowcase } from './token-showcase';

// Development-only reference page (ROADMAP 3.7): tokens, type scale, the
// Turkish character line, base components (3.3) and art components (3.5).

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('designPage');
  return { title: t('title'), robots: { index: false, follow: false } };
}

export default async function DesignPage() {
  if (!devPagesEnabled()) notFound();
  const t = await getTranslations('designPage');
  const contents = [
    ...TOKEN_SECTIONS.map((id) => ({ id, label: t(`tokens.sections.${id}`) })),
    { id: 'bilesenler', label: t('sections.components') },
    { id: 'sanat', label: t('sections.art') },
  ];

  return (
    <main className="grid gap-12 pb-24">
      <div className="mx-auto grid w-full max-w-page gap-12 px-(--page-margin) pt-12">
        <header className="grid gap-2">
          <h1 className="type-h1">{t('title')}</h1>
          <p className="max-w-prose text-muted-foreground">{t('intro')}</p>
        </header>
        <nav aria-label={t('toc')}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {contents.map(({ id, label }) => (
              <li key={id}>
                <a href={`#${id}`} className="type-label underline-offset-4 hover:underline">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <TokenShowcase />
        <ComponentShowcase />
      </div>
      <ArtShowcase />
    </main>
  );
}
