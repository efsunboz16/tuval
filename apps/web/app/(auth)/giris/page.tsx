import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { GoogleButton, OrDivider } from '@/components/auth/google-button';
import { SignInForm } from '@/components/auth/sign-in-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.signIn');
  return { title: t('title') };
}

export default async function SignInPage({ searchParams }: PageProps<'/giris'>) {
  const t = await getTranslations('auth');
  const { hata } = await searchParams;

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('signIn.title')}</h1>
      <GoogleButton />
      <OrDivider />
      {/* Any failed Google round trip lands here; the provider's detail is not shown. */}
      <SignInForm {...(hata === undefined ? {} : { initialError: 'generic' as const })} />
      <p className="text-sm">
        {t('signIn.noAccount')}{' '}
        <Link href="/kayit" className="underline underline-offset-4">
          {t('signUp.title')}
        </Link>
      </p>
    </>
  );
}
