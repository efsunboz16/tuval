import { notificationAsync, NotificationFeedbackType } from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { getWebSession, loadWebSession, setWebSession } from '@/features/upload/web-session';
import { claimedSession, reusableSession } from '@/features/upload/web-session-state';
import { t, type MessageKey } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { savePendingLink } from '@/lib/pending-link';
import { useSession } from '@/lib/session';
import { colors, spacing, type } from '@/theme';

type State =
  | { type: 'connecting' }
  | { type: 'mismatch' }
  | { type: 'error'; message: MessageKey; retry: boolean };

/** Why a claim failed, in the artist's words (DESIGN.md §8: what happened, what to do). */
function failureOf(status: number, code: string | null): State {
  switch (code) {
    case 'UPLOAD_SESSION_ACCOUNT_MISMATCH':
      return { type: 'mismatch' };
    case 'UPLOAD_SESSION_EXPIRED':
      return { type: 'error', message: 'upload.connect.expired', retry: false };
    case 'UPLOAD_SESSION_CLAIMED':
      return { type: 'error', message: 'upload.connect.used', retry: false };
  }
  if (status === 404 || status === 400) {
    return { type: 'error', message: 'upload.connect.notFound', retry: false };
  }
  if (status === 429) return { type: 'error', message: 'upload.connect.tooMany', retry: true };
  return { type: 'error', message: 'upload.connect.failed', retry: true };
}

/**
 * Connects the phone to the web's "Eser ekle" (ARCHITECTURE.md §8.2): claims the QR code's
 * session for the signed-in account, then goes on to the upload flow with the connection
 * on. The same code opened again on this phone reuses the claim it already made.
 */
export default function ConnectScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { user, me, signOut } = useSession();
  const [state, setState] = useState<State>({ type: 'connecting' });
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);
  const mounted = useRef(true);
  const userId = user?.id ?? null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // Once per attempt: the claim is not repeated when the screen re-renders.
    if (!userId || !token || started.current === attempt) return;
    started.current = attempt;

    const connected = (session: ReturnType<typeof claimedSession>) => {
      setWebSession(session);
      void notificationAsync(NotificationFeedbackType.Success).catch(() => undefined);
      router.dismissTo('/yukle');
    };

    void (async () => {
      setState({ type: 'connecting' });
      await loadWebSession();
      const again = reusableSession(getWebSession(), token, userId, new Date());
      if (again) {
        connected(again);
        return;
      }
      try {
        const res = await api['upload-sessions'].claim.$post({ json: { token } });
        if (!mounted.current) return;
        const status: number = res.status;
        if (status === 200) {
          const body = (await res.json()) as { id: string };
          connected(claimedSession({ id: body.id, token, ownerId: userId, now: new Date() }));
          return;
        }
        setState(failureOf(status, await errorCodeOf(res)));
      } catch {
        if (mounted.current) {
          setState({ type: 'error', message: 'upload.connect.failed', retry: true });
        }
      }
    })();
  }, [userId, token, attempt]);

  async function switchAccount() {
    // Signing out leaves the signed-in screens; the code opens again after the next sign-in.
    await savePendingLink({ kind: 'upload', token });
    await signOut();
  }

  if (state.type === 'mismatch') {
    return (
      <Screen
        underHeader
        footer={
          <>
            <Button onPress={() => void switchAccount()}>{t('upload.connect.switch')}</Button>
            <Button variant="outline" onPress={() => router.dismissTo('/yukle')}>
              {t('upload.connect.cancel')}
            </Button>
          </>
        }
      >
        <View style={styles.text}>
          <Text style={styles.title} accessibilityRole="header">
            {t('upload.connect.mismatchTitle')}
          </Text>
          <Text style={styles.body}>
            {t('upload.connect.mismatch', { username: me?.profile.username ?? '' })}
          </Text>
        </View>
      </Screen>
    );
  }

  if (state.type === 'error') {
    return (
      <Screen
        underHeader
        footer={
          <>
            {state.retry ? (
              <Button onPress={() => setAttempt((n) => n + 1)}>{t('common.retry')}</Button>
            ) : null}
            <Button
              variant={state.retry ? 'outline' : 'primary'}
              onPress={() => router.dismissTo('/yukle')}
            >
              {t('upload.connect.back')}
            </Button>
          </>
        }
      >
        <FormMessage tone="error">{t(state.message)}</FormMessage>
      </Screen>
    );
  }

  return (
    <Screen underHeader>
      <View style={styles.busy} accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.payne} />
        <Text style={styles.body}>{t('upload.connect.connecting')}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  text: { gap: spacing[2] },
  title: { ...type('h2'), color: colors.payne },
  body: { ...type('body'), color: colors.payne },
  busy: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
});
