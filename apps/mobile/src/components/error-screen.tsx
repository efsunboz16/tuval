import type { ErrorBoundaryProps } from 'expo-router';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { StatusBar, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { t, type MessageKey } from '@/i18n';
import { makeStyles, spacing, type } from '@/theme';

interface MessageScreenProps {
  title: MessageKey;
  body: MessageKey;
  onRetry?: () => void;
}

/**
 * A whole-screen message with a way out. Used where no provider can be relied on (a
 * crashed layout), so it needs only the theme: no safe-area context, no query client.
 */
export function MessageScreen({ title, body, onRetry }: MessageScreenProps) {
  const styles = useStyles();
  const canGoBack = router.canGoBack();
  return (
    <View style={styles.page}>
      <View style={styles.text}>
        <Text style={styles.title} accessibilityRole="header">
          {t(title)}
        </Text>
        <Text style={styles.body}>{t(body)}</Text>
      </View>
      <View style={styles.actions}>
        {onRetry ? <Button onPress={onRetry}>{t('common.retry')}</Button> : null}
        <Button
          variant={onRetry ? 'outline' : 'primary'}
          onPress={() => (canGoBack ? router.back() : router.replace('/'))}
        >
          {t(canGoBack ? 'common.back' : 'errors.backHome')}
        </Button>
      </View>
    </View>
  );
}

/**
 * Expo Router's boundary for a screen that threw while rendering: say so in plain words
 * and offer to try again, instead of a blank screen (ROADMAP 8.9).
 */
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    if (__DEV__) console.warn(error);
  }, [error]);
  return (
    <MessageScreen
      title="errors.crash.title"
      body="errors.crash.body"
      onRetry={() => void retry()}
    />
  );
}

const useStyles = makeStyles((c) => ({
  page: {
    flex: 1,
    justifyContent: 'space-between',
    padding: spacing[3],
    // No safe-area context here (a crashed root has none): clear the status bar directly.
    paddingTop: (StatusBar.currentHeight ?? spacing[5]) + spacing[4],
    backgroundColor: c.paper,
  },
  text: { gap: spacing[2] },
  title: { ...type('h3'), color: c.text },
  body: { ...type('body'), color: c.text },
  actions: { gap: spacing[2], paddingBottom: spacing[3] },
}));
