import { Stack } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { colors, type } from '@/theme';

/** Placeholder until the club page arrives in the app (ROADMAP 8.7). */
export default function ClubScreen() {
  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubs.title') }} />
      <Text style={styles.body}>{t('clubs.soon')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { ...type('body'), color: colors.payne },
});
