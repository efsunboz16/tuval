import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Screen } from '@/components/screen';
import { t, type MessageKey } from '@/i18n';
import { selectionTick } from '@/lib/haptics';
import {
  makeStyles,
  SCHEME_PREFERENCES,
  setSchemePreference,
  spacing,
  type,
  useSchemePreference,
  type SchemePreference,
} from '@/theme';

const LABEL: Record<SchemePreference, MessageKey> = {
  system: 'appearance.system',
  light: 'appearance.light',
  dark: 'appearance.dark',
};

/** Görünüm: follow the phone, or keep the paper or the night gallery (DESIGN.md §2.2). */
export default function AppearanceScreen() {
  const styles = useStyles();
  const stored = useSchemePreference();
  const [choice, setChoice] = useState<SchemePreference | null>(null);
  useEffect(() => setChoice(stored), [stored]);

  function pick(preference: SchemePreference) {
    if (preference === choice) return;
    selectionTick();
    setChoice(preference);
    void setSchemePreference(preference);
  }

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('appearance.title') }} />
      <View accessibilityRole="radiogroup" accessibilityLabel={t('appearance.title')}>
        {SCHEME_PREFERENCES.map((preference) => {
          const selected = preference === choice;
          return (
            <Pressable
              key={preference}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: choice === null }}
              disabled={choice === null}
              onPress={() => pick(preference)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <Text style={styles.label}>{t(LABEL[preference])}</Text>
              <View style={[styles.radio, selected && styles.radioOn]}>
                {selected ? <View style={styles.radioDot} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.note}>{t('appearance.note')}</Text>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
    minHeight: 56,
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  pressed: { opacity: 0.7 },
  label: { ...type('label'), color: c.text, flex: 1 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: c.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: c.text },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.text },
  note: { ...type('small'), color: c.muted },
}));
