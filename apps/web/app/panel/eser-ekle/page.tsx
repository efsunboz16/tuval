import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { WebUpload } from '@/components/upload/web-upload';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('webUpload');
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

// /panel/eser-ekle (ROADMAP 12.1): adding a work from the browser, the app's flow for
// those without it. "Eser ekle" offers this first; the QR code to the app is the other way.
export default async function AddArtworkPage() {
  const t = await getTranslations('webUpload');
  const { profile } = await requireSession('/panel/eser-ekle');

  return (
    <>
      <div className="grid gap-2">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-prose text-muted-foreground type-label-info">{t('intro')}</p>
      </div>
      <WebUpload username={profile.username} />
    </>
  );
}
