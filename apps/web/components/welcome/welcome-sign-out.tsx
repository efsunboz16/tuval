'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth-client';

/**
 * The welcome step's only way out (ARCHITECTURE.md §8.1): every other page sends an
 * account back here until it is done, so someone who does not want to go on signs out.
 */
export function WelcomeSignOut() {
  const t = useTranslations('welcome');
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    await authClient.signOut();
    router.push('/');
    router.refresh();
  }

  return (
    <p className="type-small text-muted-foreground">
      {t('notNow')}{' '}
      <Button
        type="button"
        variant="link"
        className="h-auto p-0 align-baseline"
        disabled={busy}
        onClick={() => void signOut()}
      >
        {t('signOut')}
      </Button>
    </p>
  );
}
