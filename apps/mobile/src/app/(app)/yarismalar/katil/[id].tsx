import { COMPETITION_STATEMENT_MAX } from '@tuval/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { Button } from '@/components/button';
import { ArtworkPicker } from '@/components/clubs/artwork-picker';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { enterErrorOf } from '@/features/clubs/club-state';
import { t } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { refreshCompetitions, useCompetitionCandidates } from '@/lib/queries';
import { makeStyles, type } from '@/theme';

/**
 * Yarışmaya katıl (ROADMAP 8.7): pick one of one's own works, add a few words, send. The
 * API checks every rule (open, eligible, technique, limit); this shows what it says.
 */
export default function EnterCompetitionScreen() {
  const styles = useStyles();

  const { id } = useLocalSearchParams<{ id: string }>();
  const candidates = useCompetitionCandidates(id);
  const [picked, setPicked] = useState<string | null>(null);
  const [statement, setStatement] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!picked) {
      setError(t('competitions.enter.errors.pick'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.competitions[':id'].entries.$post({
        param: { id },
        json: { artworkId: picked, statement: statement.trim() || null },
      });
      const status: number = res.status;
      if (status === 201) {
        await refreshCompetitions();
        router.back();
        return;
      }
      const code = status >= 400 && status < 500 ? await errorCodeOf(res) : null;
      setError(t(`competitions.enter.errors.${enterErrorOf(code)}`));
    } catch {
      setError(t('competitions.enter.errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  const items = candidates.data?.items ?? [];
  const open = items.some((item) => !item.entered);

  return (
    <Screen
      underHeader
      footer={
        open ? (
          <Button disabled={busy} onPress={() => void submit()}>
            {busy ? t('competitions.enter.sending') : t('competitions.enter.submit')}
          </Button>
        ) : null
      }
    >
      <Stack.Screen options={{ title: t('competitions.enter.title') }} />
      <Text style={styles.hint}>{t('competitions.enter.hint')}</Text>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {candidates.data ? (
        open ? (
          <>
            <ArtworkPicker
              items={items.map(({ artwork, entered }) => ({
                artwork,
                chosen: picked === artwork.id,
                disabled: entered || busy,
                note: entered ? t('competitions.enter.entered') : null,
                label: t('competitions.enter.pickName', { title: artwork.title }),
              }))}
              onPress={(artwork) => {
                setPicked(artwork.id);
                setError(null);
              }}
            />
            <TextField
              label={t('competitions.enter.statement')}
              hint={t('competitions.enter.statementHint', { max: COMPETITION_STATEMENT_MAX })}
              value={statement}
              onChangeText={setStatement}
              maxLength={COMPETITION_STATEMENT_MAX}
              multiline
            />
          </>
        ) : (
          <EmptyState
            action={{ label: t('manage.artworks.add'), onPress: () => router.push('/yukle') }}
          >
            {t('competitions.enter.noCandidates')}
          </EmptyState>
        )
      ) : candidates.isError ? (
        <LoadError onRetry={() => void candidates.refetch()} />
      ) : (
        <Skeleton shape="grid" />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  hint: { ...type('body'), color: c.text },
}));
