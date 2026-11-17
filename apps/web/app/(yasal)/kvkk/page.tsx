import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('legal');
  return { title: t('privacy.title') };
}

// Placeholder: the reviewed legal text arrives with ROADMAP 10.5.
export default async function LegalPage() {
  const t = await getTranslations('legal');

  return (
    <main className="mx-auto grid max-w-xl gap-4 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">{t('privacy.title')}</h1>
      <p>{t('placeholder')}</p>
      <p className="text-sm">
        <Link href="/" className="underline underline-offset-4">
          {t('home')}
        </Link>
      </p>
    </main>
  );
}
