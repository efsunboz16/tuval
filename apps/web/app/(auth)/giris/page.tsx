import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { GoogleButton, OrDivider } from '@/components/auth/google-button';
import { SignInForm } from '@/components/auth/sign-in-form';
import { NEXT_PARAM, safeNextPath, withNext } from '@/lib/paths';
import { getSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.signIn');
  return { title: t('title') };
}

export default async function SignInPage({ searchParams }: PageProps<'/giris'>) {
  const t = await getTranslations('auth');
  const { hata, [NEXT_PARAM]: requested } = await searchParams;
  const next = safeNextPath(requested);

  // Already signed in: nothing to do here.
  if (await getSession()) redirect(next);

  return (
    <>
      <h1 className="type-h2">{t('signIn.title')}</h1>
      <GoogleButton next={next} />
      <OrDivider />
      {/* Any failed Google round trip lands here; the provider's detail is not shown. */}
      <SignInForm
        next={next}
        {...(hata === undefined ? {} : { initialError: 'generic' as const })}
      />
      <p className="type-body">
        {t('signIn.noAccount')}{' '}
        <Link href={withNext('/kayit', next)} className="underline underline-offset-4">
          {t('signUp.title')}
        </Link>
      </p>
    </>
  );
}
