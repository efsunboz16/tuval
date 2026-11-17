import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { WelcomeForm } from '@/components/welcome/welcome-form';
import { initialsOf } from '@/lib/initials';
import { WELCOME_PATH } from '@/lib/paths';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('welcome');
  return { title: t('pageTitle') };
}

/**
 * Welcome step (ARCHITECTURE.md §8.1): confirm the username, add a title, photo and
 * wall colour; Google sign-ups also give their consents here. Shown once per account.
 */
export default async function WelcomePage() {
  const t = await getTranslations('welcome');
  const me = await requireSession(WELCOME_PATH);
  if (me.onboarded) redirect('/panel');

  const { profile } = me;

  return (
    <>
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t('title', { name: profile.firstName })}
        </h1>
        <p className="text-sm">{t('intro')}</p>
      </div>
      <WelcomeForm
        username={profile.username}
        title={profile.title}
        wall={me.portfolio.wall}
        avatarUrl={profile.avatarUrl}
        initials={initialsOf(profile.firstName, profile.lastName)}
        consentsPending={me.consentsPending}
      />
    </>
  );
}
