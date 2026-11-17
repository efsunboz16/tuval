import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { GoogleButton, OrDivider } from '@/components/auth/google-button';
import { SignUpForm } from '@/components/auth/sign-up-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.signUp');
  return { title: t('title') };
}

export default async function SignUpPage() {
  const t = await getTranslations('auth');

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('signUp.title')}</h1>
      <GoogleButton />
      <OrDivider />
      <SignUpForm />
      <p className="text-sm">
        {t('signUp.haveAccount')}{' '}
        <Link href="/giris" className="underline underline-offset-4">
          {t('signIn.title')}
        </Link>
      </p>
    </>
  );
}
