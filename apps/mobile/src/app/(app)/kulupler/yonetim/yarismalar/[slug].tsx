import { COMPETITION_TITLE_MAX } from '@tuval/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { refreshClubManagement, useManagedCompetitions } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

/**
 * Yarışmalar (ROADMAP 8.7), the web's /yonetim/yarismalar: start a draft with its name,
 * fill it in and publish it; open the jury once entries close.
 */
export default function ManageCompetitionsScreen() {
  const styles = useStyles();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const competitions = useManagedCompetitions(slug);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    if (title.trim() === '') {
      setError(t('clubManage.manageCompetitions.form.titleRequired'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.clubs[':slug'].competitions.$post({
        param: { slug },
        json: { title: title.trim() },
      });
      const status: number = res.status;
      if (status === 201) {
        const competition = (await res.json()) as { id: string };
        setTitle('');
        await refreshClubManagement();
        router.push({
          pathname: '/kulupler/yonetim/yarisma/[id]',
          params: { id: competition.id },
        });
        return;
      }
      setError(
        t(
          status === 429
            ? 'clubManage.manageCompetitions.errors.tooMany'
            : 'clubManage.manageCompetitions.errors.generic',
        ),
      );
    } catch {
      setError(t('clubManage.manageCompetitions.errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  const items = competitions.data?.items ?? [];

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.manageCompetitions.title') }} />
      <Text style={styles.body}>{t('clubManage.manageCompetitions.intro')}</Text>
      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.manageCompetitions.create')}
        </Text>
        {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        <TextField
          label={t('clubManage.manageCompetitions.form.title')}
          value={title}
          onChangeText={setTitle}
          maxLength={COMPETITION_TITLE_MAX}
        />
        <Button disabled={busy} onPress={() => void start()}>
          {busy
            ? t('clubManage.manageCompetitions.form.starting')
            : t('clubManage.manageCompetitions.form.start')}
        </Button>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.manageCompetitions.list.title')}
        </Text>
        {competitions.data ? (
          items.length === 0 ? (
            <EmptyState>{t('clubManage.manageCompetitions.list.empty')}</EmptyState>
          ) : (
            items.map((competition) => {
              const jury = ['judging', 'results'].includes(competition.phase);
              return (
                <View key={competition.id} style={styles.row}>
                  <Text style={styles.kind}>
                    {t(`competitions.phase.${competition.phase}`)} ·{' '}
                    {t('clubManage.manageCompetitions.list.entries', {
                      count: competition.entryCount,
                    })}
                  </Text>
                  <Text style={styles.title}>{competition.title}</Text>
                  <Text style={styles.meta}>
                    {competition.submissionDeadline
                      ? t('clubManage.manageCompetitions.list.deadline', {
                          date: formatDateTime(competition.submissionDeadline),
                        })
                      : t('clubManage.manageCompetitions.list.noDeadline')}
                  </Text>
                  <View style={styles.buttons}>
                    <Button
                      variant="link"
                      accessibilityLabel={t('clubManage.manageCompetitions.list.editName', {
                        title: competition.title,
                      })}
                      onPress={() =>
                        router.push({
                          pathname: '/kulupler/yonetim/yarisma/[id]',
                          params: { id: competition.id },
                        })
                      }
                    >
                      {t('clubManage.manageCompetitions.list.edit')}
                    </Button>
                    {jury ? (
                      <Button
                        variant="link"
                        accessibilityLabel={t('clubManage.manageCompetitions.list.juryName', {
                          title: competition.title,
                        })}
                        onPress={() =>
                          router.push({
                            pathname: '/kulupler/yonetim/juri/[id]',
                            params: { id: competition.id },
                          })
                        }
                      >
                        {t('clubManage.manageCompetitions.list.jury')}
                      </Button>
                    ) : null}
                  </View>
                </View>
              );
            })
          )
        ) : competitions.isError ? (
          <LoadError onRetry={() => void competitions.refetch()} />
        ) : (
          <Skeleton shape="list" rows={2} />
        )}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  body: { ...type('body'), color: c.text },
  section: { gap: spacing[2] },
  heading: {
    ...type('h3'),
    color: c.text,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  row: { gap: 2, paddingVertical: spacing[2], borderBottomWidth: 1, borderColor: c.cetvel },
  kind: { ...type('meta'), color: c.muted },
  title: { ...type('title'), fontSize: 18, color: c.text },
  meta: { ...type('small'), color: c.muted },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
}));
