import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { portfolioPath } from '@/lib/paths';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panel');
  return { title: t('title') };
}

// Placeholder: artworks, portfolio settings and account pages arrive in ROADMAP 4.8.
export default async function PanelPage() {
  const t = await getTranslations('panel');
  const { profile } = await requireSession('/panel');

  return (
    <>
      <h1 className="type-h2">{t('greeting', { name: profile.firstName })}</h1>
      <p>{t('underConstruction')}</p>
      <p>
        <Link href={portfolioPath(profile.username)} className="underline underline-offset-4">
          {t('viewPortfolio')}
        </Link>
      </p>
      {/* Inlined at build time (next.config.ts): the page exists exactly when this shows. */}
      {process.env.DEV_WEB_UPLOAD === 'true' ? (
        <p>
          <Link href="/panel/eser-yukle" className="underline underline-offset-4">
            {t('devUpload')}
          </Link>
        </p>
      ) : null}
    </>
  );
}
