import { usernameSchema, type UsernameAvailability } from '@tuval/shared';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { makeStyles, spacing, type, useColors } from '@/theme';

const DEBOUNCE_MS = 400;

type Result = UsernameAvailability | 'error';

export function normalizeUsername(value: string): string {
  return value.trim().toLocaleLowerCase('tr-TR');
}

/**
 * Asks the API whether a typed username is free once typing pauses, as the web does.
 * Results are kept per name; names that fail the local rules are not sent.
 */
function useAvailability(value: string): Result | 'checking' | null {
  const username = normalizeUsername(value);
  const valid = usernameSchema.safeParse(username).success;
  const [results, setResults] = useState<Record<string, Result>>({});
  const known = results[username];

  useEffect(() => {
    if (!valid || known !== undefined) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void api.me['username-available']
        .$get({ query: { u: username } })
        .then(async (res): Promise<Result> => (res.ok ? await res.json() : 'error'))
        .catch((): Result => 'error')
        .then((result) => {
          if (!cancelled) setResults((previous) => ({ ...previous, [username]: result }));
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, valid, known]);

  if (!valid) return null;
  return known ?? 'checking';
}

interface UsernameStatusProps {
  value: string;
  onUseSuggestion: (username: string) => void;
}

/** Live line under the username field, read out politely by screen readers. */
export function UsernameStatus({ value, onUseSuggestion }: UsernameStatusProps) {
  const styles = useStyles();
  const c = useColors();

  const state = useAvailability(value);

  let message: string | null = null;
  let color: string = c.muted;
  let suggestion: string | null = null;
  if (state === 'checking') {
    message = t('welcome.username.checking');
  } else if (state === 'error') {
    message = t('welcome.username.checkFailed');
  } else if (state?.available) {
    message = t('welcome.username.available');
    color = c.success;
  } else if (state) {
    message =
      state.reason === 'taken' ? t('welcome.username.taken') : t('welcome.username.reserved');
    color = c.danger;
    suggestion = state.suggestion;
  }

  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      {message ? <Text style={[styles.text, { color }]}>{message}</Text> : null}
      {suggestion ? (
        <View style={styles.suggestion}>
          <Text style={styles.text}>{t('welcome.username.suggestion', { suggestion })}</Text>
          <Button variant="link" onPress={() => onUseSuggestion(suggestion)}>
            {t('welcome.username.useSuggestion')}
          </Button>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { minHeight: 18, gap: spacing[0] },
  text: { ...type('small'), color: c.text },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], flexWrap: 'wrap' },
}));
