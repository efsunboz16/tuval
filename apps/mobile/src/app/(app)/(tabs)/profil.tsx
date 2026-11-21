import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { PortfolioScreen } from '@/components/portfolio/portfolio-screen';
import { t } from '@/i18n';
import { useSession } from '@/lib/session';
import { spacing, walls } from '@/theme';

/** Profil: your own portfolio as visitors see it, and sign-out. Editing comes in 8.6. */
export default function OwnProfileScreen() {
  const { me, signOut } = useSession();
  const [leaving, setLeaving] = useState(false);

  const footer = (
    <View style={styles.footer}>
      {me?.portfolio.status === 'draft' ? (
        <FormMessage tone="success">{t('profile.draftNote')}</FormMessage>
      ) : null}
      <Button
        variant="outline"
        disabled={leaving}
        onPress={() => {
          setLeaving(true);
          void signOut();
        }}
      >
        {leaving ? t('profile.signingOut') : t('profile.signOut')}
      </Button>
    </View>
  );

  return (
    <SafeAreaView
      style={[styles.page, { backgroundColor: walls[me?.portfolio.wall ?? 'gesso'].background }]}
      edges={['top']}
    >
      {me ? (
        <PortfolioScreen username={me.profile.username} footer={footer} />
      ) : (
        <View style={styles.footer}>{footer}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  footer: { gap: spacing[2] },
});
