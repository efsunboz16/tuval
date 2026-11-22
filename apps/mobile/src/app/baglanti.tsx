import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { t, type MessageKey } from '@/i18n';
import { api, apiBaseUrl } from '@/lib/api';
import { useSession } from '@/lib/session';
import { makeStyles, radius, spacing, type, useColors, type Palette } from '@/theme';

type Health = 'checking' | 'ok' | 'dbDown' | 'unreachable';

async function checkHealth(): Promise<Health> {
  try {
    const res = await api.health.$get();
    return res.status === 200 ? 'ok' : 'dbDown';
  } catch {
    return 'unreachable';
  }
}

const MESSAGE: Record<Health, MessageKey> = {
  checking: 'connection.checking',
  ok: 'connection.ok',
  dbDown: 'connection.dbDown',
  unreachable: 'connection.unreachable',
};

const DOT: Record<Health, keyof Palette> = {
  checking: 'wall',
  ok: 'success',
  dbDown: 'warning',
  unreachable: 'danger',
};

/**
 * Signed in, but the account could not be read (offline or the API is down) and this
 * phone has not seen the welcome step done: say so, show the API's state, retry.
 */
export default function ConnectionScreen() {
  const styles = useStyles();
  const c = useColors();
  const { reload, signOut } = useSession();
  const [health, setHealth] = useState<Health>('checking');

  const check = useCallback(() => {
    setHealth('checking');
    void checkHealth().then(setHealth);
  }, []);
  useEffect(check, [check]);

  return (
    <Screen
      footer={
        <>
          <Button
            disabled={health === 'checking'}
            onPress={() => {
              check();
              reload();
            }}
          >
            {t('connection.retry')}
          </Button>
          <Button variant="outline" onPress={() => void signOut()}>
            {t('connection.signOut')}
          </Button>
        </>
      }
    >
      <View style={styles.body}>
        <Text style={styles.title} accessibilityRole="header">
          {t('connection.title')}
        </Text>
        <Text style={styles.lead}>{t('connection.lead')}</Text>
        <View style={styles.card}>
          <Text style={styles.meta}>{t('connection.apiLabel')}</Text>
          <Text style={styles.address} selectable>
            {apiBaseUrl()}
          </Text>
          <View style={styles.statusRow} accessibilityLiveRegion="polite">
            <View
              style={[styles.dot, { backgroundColor: c[DOT[health]] as string }]}
              importantForAccessibility="no"
            />
            <Text style={styles.status}>{t(MESSAGE[health])}</Text>
          </View>
        </View>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  body: { flex: 1, justifyContent: 'center', gap: spacing[3] },
  title: { ...type('h2'), color: c.text },
  lead: { ...type('body'), color: c.text },
  card: {
    gap: spacing[1],
    padding: spacing[3],
    borderRadius: radius.control,
    backgroundColor: c.wall,
  },
  meta: { ...type('meta'), color: c.text },
  address: { ...type('label'), color: c.text },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], marginTop: spacing[1] },
  dot: { width: 10, height: 10, borderRadius: 5 },
  status: { ...type('body'), color: c.text, flexShrink: 1 },
}));
