'use client';

import { usernameSchema, type UsernameAvailability } from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

const DEBOUNCE_MS = 400;

type Result = UsernameAvailability | 'error';

export function normalizeUsername(value: string): string {
  return value.trim().toLocaleLowerCase('tr-TR');
}

/**
 * Asks the API whether a typed username is free, once the typing pauses. Results are
 * kept per name, so going back to a name already checked answers at once.
 * Names that fail the local rules are not sent; the field's own error covers them.
 */
function useAvailability(value: string): Result | 'checking' | null {
  const username = normalizeUsername(value);
  const valid = usernameSchema.safeParse(username).success;
  const [results, setResults] = useState<Record<string, Result>>({});
  const known = results[username];

  useEffect(() => {
    if (!valid || known !== undefined) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void api.me['username-available']
        .$get({ query: { u: username } }, { init: { signal: controller.signal } })
        .then(async (res): Promise<Result> => (res.ok ? await res.json() : 'error'))
        .catch((error: unknown) =>
          error instanceof DOMException && error.name === 'AbortError' ? null : 'error',
        )
        .then((result) => {
          if (result !== null) setResults((previous) => ({ ...previous, [username]: result }));
        });
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [username, valid, known]);

  if (!valid) return null;
  return known ?? 'checking';
}

interface UsernameAvailabilityProps {
  value: string;
  /** Called with a suggested free name when the user accepts it. */
  onUseSuggestion: (username: string) => void;
}

/** Live status line under the username field, announced politely to screen readers. */
export function UsernameAvailabilityStatus({ value, onUseSuggestion }: UsernameAvailabilityProps) {
  const t = useTranslations('welcome.username');
  const state = useAvailability(value);

  let message: string | null = null;
  let tone: 'ok' | 'bad' | 'neutral' = 'neutral';
  let suggestion: string | null = null;

  if (state === 'checking') {
    message = t('checking');
  } else if (state === 'error') {
    message = t('checkFailed');
  } else if (state?.available) {
    message = t('available');
    tone = 'ok';
  } else if (state) {
    message = state.reason === 'taken' ? t('taken') : t('reserved');
    tone = 'bad';
    suggestion = state.suggestion;
  }

  return (
    <div aria-live="polite" className="grid min-h-5 gap-1 type-label-info">
      {message ? (
        <p
          className={
            tone === 'ok'
              ? 'text-emerald-800 dark:text-emerald-300'
              : tone === 'bad'
                ? 'text-destructive'
                : 'text-muted-foreground'
          }
        >
          {message}
        </p>
      ) : null}
      {suggestion ? (
        <p className="flex flex-wrap items-center gap-2">
          <span>{t('suggestion', { suggestion })}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onUseSuggestion(suggestion)}
          >
            {t('useSuggestion')}
          </Button>
        </p>
      ) : null}
    </div>
  );
}
