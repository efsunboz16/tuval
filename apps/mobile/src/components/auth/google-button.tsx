import { useState } from 'react';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { t } from '@/i18n';
import { signInWithGoogle, type GoogleSignInResult } from '@/lib/google';

import { authErrorText } from './messages';

function messageOf(result: GoogleSignInResult): string | null {
  switch (result) {
    case 'ok':
    case 'cancelled':
      return null;
    case 'notConfigured':
      return t('auth.google.notConfigured');
    case 'noPlayServices':
      return t('auth.google.noPlayServices');
    case 'failed':
      return t('auth.google.failed');
    default:
      return authErrorText(result);
  }
}

/** "Google ile devam et": on success the session changes and the layout moves on. */
export function GoogleButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onPress() {
    setBusy(true);
    setMessage(null);
    const result = await signInWithGoogle();
    setBusy(false);
    setMessage(messageOf(result));
  }

  return (
    <>
      {message ? <FormMessage tone="error">{message}</FormMessage> : null}
      <Button variant="outline" disabled={busy} onPress={() => void onPress()}>
        {t('landing.google')}
      </Button>
    </>
  );
}
