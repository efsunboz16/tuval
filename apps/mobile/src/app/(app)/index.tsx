import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { useSession } from '@/lib/session';
import { colors, radius, spacing, type } from '@/theme';

/** Placeholder home until the tabs (ROADMAP 8.3): who is signed in, and "Çıkış yap". */
export default function HomeScreen() {
  const { user, me, signOut } = useSession();
  const [leaving, setLeaving] = useState(false);
  const name = me?.profile.firstName ?? user?.name ?? '';

  return (
    <Screen
      footer={
        <Button
          variant="outline"
          disabled={leaving}
          onPress={() => {
            setLeaving(true);
            void signOut();
          }}
        >
          {leaving ? t('home.signingOut') : t('home.signOut')}
        </Button>
      }
    >
      <View style={styles.body}>
        <Text style={styles.title} accessibilityRole="header">
          {t('home.greeting', { name })}
        </Text>
        <Text style={styles.lead}>{t('home.lead')}</Text>
        {me ? (
          <View style={styles.card}>
            <Text style={styles.meta} selectable>
              {t('home.portfolio', { username: me.profile.username })}
            </Text>
          </View>
        ) : (
          <FormMessage tone="success">{t('home.offline')}</FormMessage>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, justifyContent: 'center', gap: spacing[3] },
  title: { ...type('h2'), color: colors.payne },
  lead: { ...type('body'), color: colors.payne },
  card: { padding: spacing[3], borderRadius: radius.control, backgroundColor: colors.gesso },
  meta: { ...type('meta'), color: colors.payne },
});
