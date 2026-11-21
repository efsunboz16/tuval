import { authErrorKey, type AuthErrorKey } from '@tuval/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { authErrorText } from '@/components/auth/messages';
import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { authClient, VERIFIED_CALLBACK_PATH } from '@/lib/auth';
import { colors, type } from '@/theme';

/** After sign-up (or a sign-in refused for an unverified address): check your inbox. */
export default function VerifyEmailScreen() {
  const router = useRouter();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | AuthErrorKey>('idle');

  async function resend() {
    if (!email) return;
    setState('sending');
    const { error } = await authClient.sendVerificationEmail({
      email,
      callbackURL: VERIFIED_CALLBACK_PATH,
    });
    setState(error ? authErrorKey(error) : 'sent');
  }

  return (
    <Screen
      underHeader
      footer={
        <>
          {email ? (
            <Button variant="outline" disabled={state === 'sending'} onPress={() => void resend()}>
              {state === 'sending'
                ? t('auth.verify.resendSubmitting')
                : t('auth.verify.resendSubmit')}
            </Button>
          ) : null}
          <Button onPress={() => router.replace('/giris')}>{t('auth.verify.toSignIn')}</Button>
        </>
      }
    >
      <Text style={styles.title} accessibilityRole="header">
        {t('auth.verify.title')}
      </Text>
      <Text style={styles.body}>
        {email ? t('auth.verify.checkInbox', { email }) : t('auth.verify.checkInboxNoEmail')}
      </Text>
      {state === 'sent' ? (
        <FormMessage tone="success">{t('auth.verify.resent')}</FormMessage>
      ) : null}
      {state !== 'idle' && state !== 'sent' && state !== 'sending' ? (
        <FormMessage tone="error">{authErrorText(state)}</FormMessage>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...type('h2'), color: colors.payne },
  body: { ...type('body'), color: colors.payne },
});
