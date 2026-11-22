import { BRAND } from '@tuval/shared';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { pushState, turnPushOff, turnPushOn, type PushState } from '@/features/push/push';
import { t } from '@/i18n';
import { colors, lines, spacing, type } from '@/theme';

type Problem = 'unavailable' | 'failed' | null;

/**
 * Bildirim ayarları (ROADMAP 8.8): pushes on this phone, one switch. Every in-app
 * notification comes as a push while it is on. When Android's permission is off, only the
 * phone's own settings can turn it back on; the screen reads it again on return.
 */
export default function PushSettingsScreen() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);

  const read = useCallback(() => {
    void pushState().then(setState, () => setState(null));
  }, []);
  useFocusEffect(read);

  const on = state === 'on' || state === 'denied';

  async function change(value: boolean) {
    setBusy(true);
    setProblem(null);
    if (value) {
      const result = await turnPushOn();
      if (result === 'unavailable' || result === 'failed') setProblem(result);
    } else if (!(await turnPushOff())) {
      setProblem('failed');
    }
    read();
    setBusy(false);
  }

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('notifications.push.title') }} />
      <View style={styles.row}>
        <Text style={styles.label} nativeID="push-toggle">
          {t('notifications.push.toggle')}
        </Text>
        <Switch
          accessibilityLabelledBy="push-toggle"
          accessibilityLabel={t('notifications.push.toggle')}
          value={on}
          disabled={busy || state === null}
          onValueChange={(value) => void change(value)}
          trackColor={{ true: colors.payne, false: lines.input }}
          thumbColor={colors.titanyum}
        />
      </View>
      <Text style={styles.body} accessibilityLiveRegion="polite">
        {busy
          ? t('notifications.push.working')
          : state === 'on'
            ? t('notifications.push.on')
            : state === 'denied'
              ? t('notifications.push.denied', { app: BRAND.name })
              : t('notifications.push.off')}
      </Text>
      {state === 'denied' ? (
        <Button variant="outline" onPress={() => void Linking.openSettings()}>
          {t('notifications.push.openSettings')}
        </Button>
      ) : null}
      {problem ? (
        <FormMessage tone="error">
          {problem === 'unavailable'
            ? t('notifications.push.unavailable')
            : t('notifications.push.failed')}
        </FormMessage>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
    minHeight: 56,
    borderBottomWidth: 1,
    borderColor: lines.cetvel,
  },
  label: { ...type('label'), color: colors.payne, flex: 1 },
  body: { ...type('body'), color: colors.payne },
});
