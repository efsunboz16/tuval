import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { EmptyState } from '@/components/states';
import { Screen } from '@/components/screen';
import { UploadRow } from '@/components/upload/upload-row';
import { useUploadQueue } from '@/features/upload/queue';
import { finishWebSession, useWebSession } from '@/features/upload/web-session';
import { t } from '@/i18n';
import { portfolioHref } from '@/lib/navigation';
import { useSession } from '@/lib/session';
import { makeStyles, type } from '@/theme';

/** Long enough to see the work arrive ("Eklendi") before the list opens. */
const DONE_PAUSE_MS = 1200;

/**
 * The work just added, on its way (progress, retry), above anything else still queued.
 * Leaving the screen does not stop it: the queue runs for the whole signed-in app.
 */
export default function SendScreen() {
  const styles = useStyles();

  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user, me } = useSession();
  const { items, progress } = useUploadQueue(user?.id ?? null);
  const current = items.find((item) => item.id === id) ?? null;
  const others = items.filter((item) => item.id !== id);
  const done = current?.step === 'done';
  const webSession = useWebSession(user?.id ?? null);

  // Sent while watching, not connected to the web: go on to Eserlerim, where the new work
  // is. Only on the change to done, so reopening a finished upload does not jump away.
  const wasDone = useRef(done);
  useEffect(() => {
    if (!done || wasDone.current || webSession) {
      wasDone.current = done;
      return;
    }
    wasDone.current = true;
    const timer = setTimeout(() => {
      router.dismissTo('/');
      router.push('/duzenle/eserler');
    }, DONE_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [done, webSession]);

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

const useStyles = makeStyles((c) => ({
  note: { ...type('small'), color: c.muted },
  heading: { ...type('h3'), color: c.text },
}));
