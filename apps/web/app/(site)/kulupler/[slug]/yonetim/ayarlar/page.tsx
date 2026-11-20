import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { ClubForm } from '@/components/clubs/club-form';
import { ClubMediaUpload } from '@/components/clubs/club-media-upload';
import { loadClub } from '@/lib/clubs';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.manage.settings');
  return { title: t('title'), robots: { index: false } };
}

/** The club's logo, cover and details (ROADMAP 6.2). The layout already checked the role. */
export default async function ClubSettingsPage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/ayarlar'>) {
  const { slug } = await params;
  const club = await loadClub(slug);
  if (!club) notFound();
  const t = await getTranslations('clubs.manage.settings');

  return (
    <>
      <h1 className="type-h2">{t('title')}</h1>
      <section aria-labelledby="club-media" className="grid gap-6">
        <h2 id="club-media" className="type-h4">
          {t('media')}
        </h2>
        <div className="grid gap-8 sm:grid-cols-[auto_minmax(0,1fr)]">
          <ClubMediaUpload slug={club.slug} purpose="logo" initialUrl={club.logoUrl} />
          <ClubMediaUpload slug={club.slug} purpose="cover" initialUrl={club.coverUrl} />
        </div>
      </section>
      <section aria-labelledby="club-info" className="grid gap-6 border-t border-cetvel pt-8">
        <h2 id="club-info" className="type-h4">
          {t('info')}
        </h2>
        <ClubForm club={club} />
      </section>
    </>
  );
}
