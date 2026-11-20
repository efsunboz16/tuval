'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth-client';
import { AFTER_SIGN_IN_PATH, WELCOME_PATH, withNext } from '@/lib/paths';

export function GoogleButton({ next = AFTER_SIGN_IN_PATH }: { next?: string }) {
  const t = useTranslations('auth');
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signIn() {
    setPending(true);
    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: next,
      // A first Google sign-in creates the account: it still has to give its consents.
      newUserCallbackURL: withNext(WELCOME_PATH, next),
      errorCallbackURL: '/giris?hata=google',
    });
    // On success the browser is already navigating to Google.
    if (error) {
      setPending(false);
      router.push('/giris?hata=google');
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      disabled={pending}
      onClick={() => void signIn()}
    >
      {t('google')}
    </Button>
  );
}

export function OrDivider() {
  const t = useTranslations('auth');
  return (
    <div
      className="text-muted-foreground flex items-center gap-3 type-label-info"
      aria-hidden="true"
    >
      <span className="bg-border h-px flex-1" />
      {t('or')}
      <span className="bg-border h-px flex-1" />
    </div>
  );
}
