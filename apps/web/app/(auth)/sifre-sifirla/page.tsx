import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { FormMessage } from '@/components/auth/fields';
import { RequestResetForm, ResetPasswordForm } from '@/components/auth/password-reset-forms';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.reset');
  return { title: t('title') };
}

export default async function ResetPasswordPage({ searchParams }: PageProps<'/sifre-sifirla'>) {
  const t = await getTranslations('auth');
  const { token, error } = await searchParams;
  const resetToken = typeof token === 'string' && token.length > 0 ? token : null;

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('reset.title')}</h1>

      {resetToken ? (
        <>
          <p className="text-sm">{t('reset.newPasswordIntro')}</p>
          <ResetPasswordForm token={resetToken} />
        </>
      ) : (
        <>
          {/* The emailed link was invalid or expired; offer a new one. */}
          {error === undefined ? (
            <p className="text-sm">{t('reset.intro')}</p>
          ) : (
            <FormMessage tone="error">{t('reset.linkExpired')}</FormMessage>
          )}
          <RequestResetForm />
        </>
      )}

      <p className="text-sm">
        <Link href="/giris" className="underline underline-offset-4">
          {t('backToSignIn')}
        </Link>
      </p>
    </>
  );
}
