'use client';

import { usernameSchema, type OwnProfile } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import {
  normalizeUsername,
  UsernameAvailabilityStatus,
} from '@/components/welcome/username-availability';
import { api } from '@/lib/api';

/**
 * Username change on /panel/profil. The portfolio's address changes with it; after the
 * first change it can be changed again once every 30 days (the API enforces it).
 */

type Error = 'invalid' | 'taken' | 'tooSoon' | 'tooManyRequests' | 'generic';

export function UsernameForm({ profile }: { profile: OwnProfile }) {
  const t = useTranslations('panelProfile.username');
  const tWelcome = useTranslations('welcome.username');
  const format = useFormatter();
  const router = useRouter();
  const [value, setValue] = useState(profile.username);
  const [current, setCurrent] = useState(profile.username);
  const [availableAt, setAvailableAt] = useState(profile.usernameChangeAvailableAt);
  const [status, setStatus] = useState<
    { kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; error: Error }
  >({ kind: 'idle' });

  const username = normalizeUsername(value);
  const changed = username !== current;
  const locked = availableAt !== null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!usernameSchema.safeParse(username).success) {
      return setStatus({ kind: 'error', error: 'invalid' });
    }
    setStatus({ kind: 'saving' });
    const res = await api.me.username.$patch({ json: { username } });
    if (res.ok) {
      const saved = await res.json();
      setCurrent(saved.username);
      setValue(saved.username);
      setAvailableAt(saved.usernameChangeAvailableAt);
      setStatus({ kind: 'saved' });
      router.refresh();
      return;
    }
    // Read the status as a plain number: the typed client only knows the documented ones.
    const code: number = res.status;
    if (code === 429) return setStatus({ kind: 'error', error: 'tooManyRequests' });
    const body = await res.json().catch(() => null);
    const errorCode = body && 'error' in body ? body.error.code : null;
    setStatus({
      kind: 'error',
      error:
        errorCode === 'USERNAME_TAKEN'
          ? 'taken'
          : errorCode === 'USERNAME_CHANGE_TOO_SOON'
            ? 'tooSoon'
            : code === 400
              ? 'invalid'
              : 'generic',
    });
  }

  return (
    <form noValidate className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
      <div className="grid gap-2">
        <TextField
          id="username"
          label={tWelcome('label')}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          disabled={locked}
          hint={
            locked
              ? t('locked', { date: format.dateTime(new Date(availableAt), { dateStyle: 'long' }) })
              : t('hint', { username: username || '…' })
          }
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setStatus({ kind: 'idle' });
          }}
        />
        {changed && !locked ? (
          <>
            <UsernameAvailabilityStatus value={value} onUseSuggestion={setValue} />
            <p className="text-muted-foreground type-label-info">{t('changeNote')}</p>
          </>
        ) : null}
      </div>
      <div aria-live="polite" className="empty:hidden">
        {status.kind === 'saved' ? (
          <FormMessage tone="success">{t('saved', { username: current })}</FormMessage>
        ) : null}
        {status.kind === 'error' ? (
          <FormMessage tone="error">{t(`errors.${status.error}`)}</FormMessage>
        ) : null}
      </div>
      {locked ? null : (
        <div>
          <Button type="submit" variant="outline" disabled={!changed || status.kind === 'saving'}>
            {status.kind === 'saving' ? t('saving') : t('save')}
          </Button>
        </div>
      )}
    </form>
  );
}
