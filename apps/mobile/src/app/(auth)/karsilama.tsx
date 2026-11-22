import { BRAND } from '@tuval/shared';
import { Link } from 'expo-router';
import { Text, View } from 'react-native';

import { GoogleButton } from '@/components/auth/google-button';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { makeStyles, spacing, type } from '@/theme';

/** Karşılama: the brand, one sentence, and the three ways in, in the thumb zone. */
export default function LandingScreen() {
  const styles = useStyles();

  return (
    <Screen
      footer={
        <>
          <GoogleButton />
          <Link href="/giris" asChild>
            <Button>{t('landing.signIn')}</Button>
          </Link>
          <Link href="/kayit" asChild>
            <Button variant="outline">{t('landing.signUp')}</Button>
          </Link>
        </>
      }
    >
      <View style={styles.hero}>
        <View style={styles.bar} importantForAccessibility="no" />
        <Text style={styles.brand} accessibilityRole="header">
          {BRAND.name}
        </Text>
        <Text style={styles.lead}>{t('landing.lead')}</Text>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { flex: 1, justifyContent: 'center', gap: spacing[3] },
  bar: { width: 48, height: 6, backgroundColor: c.accent },
  brand: { ...type('display'), color: c.text },
  lead: { ...type('title'), fontWeight: '400', color: c.text },
}));
