import { LIVE_EVENT_JOIN_CODE_LENGTH } from '@tuval/shared';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { refreshLiveEvents } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

const KNOWN = [
  'LIVE_EVENT_CODE_INVALID',
  'LIVE_EVENT_FULL',
  'LIVE_EVENT_CLOSED',
  'FORBIDDEN',
] as const;
type CodeError = (typeof KNOWN)[number] | 'shape' | 'tooMany' | 'generic';

/**
 * Joining with the code on the stage (ROADMAP 11.1, 11.9, EVENTS.md §3): six digits, then
 * the room. The stage's QR code opens the event's page, where joining leads there too.
 */
export default function LiveEventCodeScreen() {
  const styles = useStyles();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CodeError | null>(null);

  async function submit() {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== LIVE_EVENT_JOIN_CODE_LENGTH) return setError('shape');
    setBusy(true);
    setError(null);
    try {
      const res = await api['live-events']['join-by-code'].$post({ json: { code: digits } });
      const status: number = res.status;
      if (res.status === 200) {
        const joined = await res.json();
        await refreshLiveEvents();
        router.replace({ pathname: '/etkinlikler/[slug]/oda', params: { slug: joined.slug } });
        return;
      }
      if (status === 429) return setError('tooMany');
      const found = await errorCodeOf(res);
      setError(KNOWN.find((known) => known === found) ?? 'generic');
    } catch {
      setError('generic');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      underHeader
      footer={
        <>
          <Button disabled={busy} onPress={() => void submit()}>
            {t('liveEvents.code.submit')}
          </Button>
          <Button variant="outline" onPress={() => router.push('/kod-okut')}>
            {t('liveEvents.code.scan')}
          </Button>
        </>
      }
    >
      <Stack.Screen options={{ title: t('liveEvents.code.title') }} />
      <View style={styles.text}>
        <Text style={styles.lead}>{t('liveEvents.code.lead')}</Text>
      </View>
      <TextField
        label={t('liveEvents.code.label')}
        value={code}
        onChangeText={setCode}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={LIVE_EVENT_JOIN_CODE_LENGTH + 1}
        onSubmitEditing={() => void submit()}
        error={error === 'shape' ? t('liveEvents.code.errors.shape') : undefined}
      />
      {error && error !== 'shape' ? (
        <FormMessage tone="error">{t(`liveEvents.code.errors.${error}`)}</FormMessage>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  text: { gap: spacing[2] },
  lead: { ...type('body'), color: c.text },
}));
