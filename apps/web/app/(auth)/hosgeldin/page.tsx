import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { WelcomeForm } from '@/components/welcome/welcome-form';
import { WelcomeSignOut } from '@/components/welcome/welcome-sign-out';
import { initialsOf } from '@/lib/initials';
import { AFTER_SIGN_IN_PATH, NEXT_PARAM, safeNextPath, WELCOME_PATH, withNext } from '@/lib/paths';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('welcome');
  return { title: t('pageTitle') };
}

/**
 * Welcome step (ARCHITECTURE.md §8.1): confirm the username, add a title, photo and
 * wall colour; Google sign-ups also give their consents here. Shown once per account, and
 * every other page leads back here until it is done (proxy.ts).
 */
export default async function WelcomePage({ searchParams }: PageProps<'/hosgeldin'>) {
  const t = await getTranslations('welcome');
  // Where the person was going before signing up (an invite link, say).
  const requested = safeNextPath((await searchParams)[NEXT_PARAM]);
  const next = requested === AFTER_SIGN_IN_PATH ? undefined : requested;
  const me = await requireSession(withNext(WELCOME_PATH, next));
  if (me.onboarded) redirect(next ?? '/panel');

  const { profile } = me;

  return (
    <>
      <div className="grid gap-2">
        <h1 className="type-h2">{t('title', { name: profile.firstName })}</h1>
        <p className="type-body">{t('intro')}</p>
      </div>
      <WelcomeForm
        username={profile.username}
        title={profile.title}
        wall={me.portfolio.wall}
        avatarUrl={profile.avatarUrl}
        initials={initialsOf(profile.firstName, profile.lastName)}
        consentsPending={me.consentsPending}
        next={next}
      />
      <WelcomeSignOut />
    </>
  );
}
