import { BRAND } from '@tuval/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { t, type MessageKey } from '@/i18n';
import { api, apiBaseUrl } from '@/lib/api';
import { colors, radius, spacing, type } from '@/theme';

type Health = 'checking' | 'ok' | 'dbDown' | 'unreachable';

/** Asks the API's /health, as the scaffold's acceptance (ROADMAP 8.1) wants. */
async function checkHealth(): Promise<Health> {
  try {
    const res = await api.health.$get();
    if (res.status === 200) return 'ok';
    return 'dbDown';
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

/** Placeholder home until the tabs (ROADMAP 8.3): the brand and whether the API answers. */
export default function ConnectionScreen() {
  const [health, setHealth] = useState<Health>('checking');

  const check = useCallback(() => {
    setHealth('checking');
    void checkHealth().then(setHealth);
  }, []);

  useEffect(check, [check]);

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.body}>
        <Text style={styles.brand} accessibilityRole="header">
          {BRAND.name}
        </Text>
        <Text style={styles.lead}>{t('connection.lead')}</Text>

        <View style={styles.card}>
          <Text style={styles.meta}>{t('connection.apiLabel')}</Text>
          <Text style={styles.address} selectable>
            {apiBaseUrl()}
          </Text>
          <View style={styles.statusRow} accessibilityLiveRegion="polite">
            <View
              style={[styles.dot, { backgroundColor: DOT[health] }]}
              importantForAccessibility="no"
            />
            <Text style={styles.status}>{t(MESSAGE[health])}</Text>
          </View>
        </View>
      </View>

      {/* The action sits in the thumb zone (DESIGN.md §5.4). */}
      <Pressable
        accessibilityRole="button"
        disabled={health === 'checking'}
        onPress={check}
        style={({ pressed }) => [
          styles.button,
          (pressed || health === 'checking') && styles.buttonDim,
        ]}
      >
        <Text style={styles.buttonText}>{t('connection.retry')}</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const DOT: Record<Health, string> = {
  checking: colors.gesso,
  ok: colors.krom,
  dbDown: colors.okr,
  unreachable: colors.alizarin,
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.titanyum,
    paddingHorizontal: spacing[3],
    paddingBottom: spacing[3],
  },
  body: { flex: 1, justifyContent: 'center', gap: spacing[4] },
  brand: { ...type('display'), color: colors.payne },
  lead: { ...type('body'), color: colors.payne },
  card: {
    gap: spacing[1],
    padding: spacing[3],
    borderRadius: radius.control,
    backgroundColor: colors.gesso,
  },
  meta: { ...type('meta'), color: colors.payne },
  address: { ...type('label'), color: colors.payne },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], marginTop: spacing[1] },
  dot: { width: 10, height: 10, borderRadius: 5 },
  status: { ...type('body'), color: colors.payne, flexShrink: 1 },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control,
    backgroundColor: colors.payne,
  },
  buttonDim: { opacity: 0.7 },
  buttonText: { ...type('label'), color: colors.titanyum },
});
