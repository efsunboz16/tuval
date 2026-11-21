import { StyleSheet, Text } from 'react-native';

import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { colors, type } from '@/theme';

/** The centre tab. The upload flow (camera, corners, details, send) arrives in ROADMAP 8.4. */
export default function AddScreen() {
  return (
    <Screen>
      <Text style={styles.title} accessibilityRole="header">
        {t('add.title')}
      </Text>
      <Text style={styles.body}>{t('add.lead')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...type('h2'), color: colors.payne },
  body: { ...type('body'), color: colors.payne },
});
