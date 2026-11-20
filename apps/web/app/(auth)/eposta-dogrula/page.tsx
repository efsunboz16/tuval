import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { FormMessage } from '@/components/auth/fields';
import { ResendVerification } from '@/components/auth/resend-verification';
import { Button } from '@/components/ui/button';
import { NEXT_PARAM, safeNextPath, WELCOME_PATH, withNext } from '@/lib/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.verify');
  return { title: t('title') };
}

/**
 * Three states, chosen by the query string:
 * - `?durum=tamam`: the API verified the link and signed the user in.
 * - `?error=…`: the link was invalid or expired.
 * - neither: just signed up; waiting for the user to open the email.
 */
export default async function VerifyEmailPage({ searchParams }: PageProps<'/eposta-dogrula'>) {
  const t = await getTranslations('auth');
  const { durum, error, [NEXT_PARAM]: requested } = await searchParams;
  const next = safeNextPath(requested);

  if (error === undefined && durum === 'tamam') {
    return (
      <>
        <h1 className="type-h2">{t('verify.doneTitle')}</h1>
        <p className="type-body">{t('verify.doneBody')}</p>
        <Button asChild>
          {/* /hosgeldin sends accounts that already finished it on to the panel. */}
          <Link href={withNext(WELCOME_PATH, next)}>{t('verify.continue')}</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <h1 className="type-h2">{t('verify.title')}</h1>
      {error === undefined ? (
        <p className="type-body">{t('verify.checkInbox')}</p>
      ) : (
        <FormMessage tone="error">{t('verify.linkExpired')}</FormMessage>
      )}
      <ResendVerification next={next} />
      <p className="type-body">
        <Link href="/giris" className="underline underline-offset-4">
          {t('backToSignIn')}
        </Link>
      </p>
    </>
  );
}
