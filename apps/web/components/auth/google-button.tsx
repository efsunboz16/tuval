'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { AFTER_SIGN_IN_PATH, authClient } from '@/lib/auth-client';

export function GoogleButton() {
  const t = useTranslations('auth');
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signIn() {
    setPending(true);
    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: AFTER_SIGN_IN_PATH,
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
    <div className="text-muted-foreground flex items-center gap-3 text-sm" aria-hidden="true">
      <span className="bg-border h-px flex-1" />
      {t('or')}
      <span className="bg-border h-px flex-1" />
    </div>
  );
}
