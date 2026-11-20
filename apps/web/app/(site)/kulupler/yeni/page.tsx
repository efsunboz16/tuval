import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { ResendVerification } from '@/components/auth/resend-verification';
import { ClubForm } from '@/components/clubs/club-form';
import { NEW_CLUB_PATH } from '@/lib/club-paths';
import { WELCOME_PATH } from '@/lib/paths';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.new');
  return { title: t('title'), description: t('metaDescription'), robots: { index: false } };
}

/**
 * /kulupler/yeni (ARCHITECTURE.md §8.4): a signed-in user with a verified email makes a
 * club and becomes its owner. Without a verified email the form is not offered; the API
 * refuses it anyway (EMAIL_NOT_VERIFIED).
 */
export default async function NewClubPage() {
  const me = await requireSession(NEW_CLUB_PATH);
  if (!me.onboarded) redirect(WELCOME_PATH);
  const t = await getTranslations('clubs.new');

  return (
    <div className="mx-auto grid w-full max-w-2xl grid-cols-[minmax(0,1fr)] gap-8 px-(--page-margin) py-10 lg:py-14">
      <header className="grid gap-4">
        <h1 className="type-h1">{t('title')}</h1>
        <p className="type-body text-muted-foreground">{t('intro')}</p>
      </header>
      {me.user.emailVerified || me.user.platformRole === 'admin' ? (
        <ClubForm />
      ) : (
        <div className="grid gap-6">
          <p role="status" className="rounded-control border border-foreground px-4 py-3">
            {t('unverified')}
          </p>
          <ResendVerification />
        </div>
      )}
    </div>
  );
}
