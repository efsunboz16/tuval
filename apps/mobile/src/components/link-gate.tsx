import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { parseAppLink, screenOf } from '@/lib/app-link';
import { savePendingLink, takePendingLink } from '@/lib/pending-link';
import { useSession } from '@/lib/session';
import { HOME_OF } from '@/lib/session-state';
import { makeStyles, spacing, type } from '@/theme';

/**
 * Where an opened link (tuval://m/yukle/…, tuval://davet/…) lands, whatever the session:
 * these routes sit outside the root layout's protected groups. Signed in, it goes on to
 * the screen that acts on it; otherwise the link is kept and opened after sign-in (the QR
 * code grants nothing by itself, ARCHITECTURE.md §8.2).
 */
export function LinkGate({ address }: { address: string }) {
  const styles = useStyles();

  const { status } = useSession();
  const link = parseAppLink(address);
  const [kept, setKept] = useState(false);

  useEffect(() => {
    if (!link || status === 'ready' || status === 'loading') return;
    void savePendingLink(link).then(() => setKept(true));
    // The parsed link is the same for the same address.
  }, [address, status]);

  if (status === 'loading') return null;

  if (!link) {
    return (
      <Screen>
        <Text style={styles.body}>{t('common.notFound')}</Text>
        <Button onPress={() => router.replace(HOME_OF[status])}>{t('common.back')}</Button>
      </Screen>
    );
  }

  if (status === 'ready') return <Redirect href={screenOf(link)} />;
  // The welcome step, or no API: the kept link opens once the app is reachable and ready.
  if (status !== 'signedOut') return kept ? <Redirect href={HOME_OF[status]} /> : null;

  const upload = link.kind === 'upload';
  return (
    <Screen
      footer={
        <>
          <Button onPress={() => router.replace('/giris')}>{t('link.signIn')}</Button>
          <Button variant="outline" onPress={() => router.replace('/kayit')}>
            {t('link.signUp')}
          </Button>
          <Button
            variant="link"
            onPress={() => {
              void takePendingLink();
              router.replace(HOME_OF.signedOut);
            }}
          >
            {t('link.later')}
          </Button>
        </>
      }
    >
      <View style={styles.text}>
        <Text style={styles.title} accessibilityRole="header">
          {t(upload ? 'link.uploadTitle' : 'link.inviteTitle')}
        </Text>
        <Text style={styles.body}>
          {t(upload ? 'link.uploadSignedOut' : 'link.inviteSignedOut')}
        </Text>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  text: { gap: spacing[2], paddingTop: spacing[6] },
  title: { ...type('h2'), color: c.text },
  body: { ...type('body'), color: c.text },
}));
