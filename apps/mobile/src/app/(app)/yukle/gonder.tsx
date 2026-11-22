import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { EmptyState } from '@/components/states';
import { Screen } from '@/components/screen';
import { UploadRow } from '@/components/upload/upload-row';
import { useUploadQueue } from '@/features/upload/queue';
import { finishWebSession, useWebSession } from '@/features/upload/web-session';
import { t } from '@/i18n';
import { portfolioHref } from '@/lib/navigation';
import { useSession } from '@/lib/session';
import { colors, type } from '@/theme';

/**
 * The work just added, on its way (progress, retry), above anything else still queued.
 * Leaving the screen does not stop it: the queue runs for the whole signed-in app.
 */
export default function SendScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user, me } = useSession();
  const { items, progress } = useUploadQueue(user?.id ?? null);
  const current = items.find((item) => item.id === id) ?? null;
  const others = items.filter((item) => item.id !== id);
  const done = current?.step === 'done';
  const webSession = useWebSession(user?.id ?? null);

  // Connected to the web: another work, or "Bitir"; the web shows them as they arrive.
  const footer = webSession ? (
    <>
      <Button onPress={() => router.replace('/yukle')}>{t('upload.send.addAnother')}</Button>
      <Button
        variant="outline"
        accessibilityHint={t('upload.connected.finishHint')}
        onPress={() => {
          finishWebSession();
          router.dismissTo('/');
        }}
      >
        {t('upload.connected.finish')}
      </Button>
    </>
  ) : (
    <>
      {done && me ? (
        <Button
          onPress={() => {
            router.dismissTo('/');
            router.push(portfolioHref(me.profile.username));
          }}
        >
          {t('upload.send.viewPortfolio')}
        </Button>
      ) : null}
      <Button variant={done ? 'outline' : 'primary'} onPress={() => router.replace('/yukle')}>
        {t('upload.send.addAnother')}
      </Button>
    </>
  );

  return (
    <Screen underHeader footer={footer}>
      {current ? (
        <UploadRow item={current} sent={progress.get(current.id)} />
      ) : items.length === 0 ? (
        <EmptyState>{t('upload.send.empty')}</EmptyState>
      ) : null}
      {current && !done ? <Text style={styles.note}>{t('upload.send.resumeNote')}</Text> : null}
      {webSession ? <Text style={styles.note}>{t('upload.connected.body')}</Text> : null}
      {others.length > 0 ? (
        <View>
          <Text style={styles.heading} accessibilityRole="header">
            {t('upload.source.pending')}
          </Text>
          {others.map((item) => (
            <UploadRow key={item.id} item={item} sent={progress.get(item.id)} />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { ...type('small'), color: colors.grafit },
  heading: { ...type('h3'), color: colors.payne },
});
