import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { GoogleButton, OrDivider } from '@/components/auth/google-button';
import { SignUpForm } from '@/components/auth/sign-up-form';
import { NEXT_PARAM, safeNextPath, SIGN_IN_PATH, withNext } from '@/lib/paths';
import { getSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.signUp');
  return { title: t('title') };
}

export default async function SignUpPage({ searchParams }: PageProps<'/kayit'>) {
  const t = await getTranslations('auth');
  // Where to go once signed up, verified and welcomed: an invite link, say.
  const next = safeNextPath((await searchParams)[NEXT_PARAM]);

  if (await getSession()) redirect(next);

  return (
    <>
      <h1 className="type-h2">{t('signUp.title')}</h1>
      <GoogleButton next={next} />
      <OrDivider />
      <SignUpForm next={next} />
      <p className="type-body">
        {t('signUp.haveAccount')}{' '}
        <Link href={withNext(SIGN_IN_PATH, next)} className="underline underline-offset-4">
          {t('signIn.title')}
        </Link>
      </p>
    </>
  );
}
