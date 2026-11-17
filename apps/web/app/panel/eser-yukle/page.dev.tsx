import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { DevArtworkUpload } from '@/components/dev/dev-artwork-upload';
import { portfolioPath } from '@/lib/paths';
import { requireSession } from '@/lib/session';

// A page only when the build has DEV_WEB_UPLOAD=true (`pageExtensions` in next.config.ts):
// artworks are uploaded from the phone; this stands in until the app exists (ROADMAP 4.5).

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('devUpload');
  return { title: t('title'), robots: { index: false, follow: false } };
}

export default async function DevUploadPage() {
  const t = await getTranslations('devUpload');
  const { profile } = await requireSession('/panel/eser-yukle');

  return (
    <>
      <h1 className="type-h2">{t('title')}</h1>
      <p className="type-label-info text-muted-foreground">{t('intro')}</p>
      <DevArtworkUpload portfolioHref={portfolioPath(profile.username)} />
    </>
  );
}
