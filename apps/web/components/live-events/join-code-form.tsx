'use client';

import { LIVE_EVENT_JOIN_CODE_LENGTH } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { errorCodeOf } from '@/lib/api-error';
import { liveEventRoomPath } from '@/lib/live-event-paths';

const KNOWN = [
  'LIVE_EVENT_CODE_INVALID',
  'LIVE_EVENT_FULL',
  'LIVE_EVENT_CLOSED',
  'FORBIDDEN',
] as const;
type CodeError = (typeof KNOWN)[number] | 'shape' | 'tooMany' | 'generic';

/** The six digits from the stage (EVENTS.md §3): joins, then opens the event's page. */
export function JoinCodeForm({ initialCode = '' }: { initialCode?: string }) {
  const t = useTranslations('liveEvents.code');
  const id = useId();
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CodeError | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const digits = code.replace(/\D/g, '');
    if (digits.length !== LIVE_EVENT_JOIN_CODE_LENGTH) return setError('shape');
    setBusy(true);
    setError(null);
    const res = await api['live-events']['join-by-code'].$post({ json: { code: digits } });
    if (res.status === 200) {
      const joined = await res.json();
      router.push(liveEventRoomPath(joined.slug));
      return;
    }
    setBusy(false);
    if (res.status === 429) return setError('tooMany');
    const found = await errorCodeOf(res);
    setError(KNOWN.find((known) => known === found) ?? 'generic');
  }

  return (
    <form noValidate className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-code`}>{t('label')}</Label>
        <Input
          id={`${id}-code`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={LIVE_EVENT_JOIN_CODE_LENGTH + 1}
          className="h-16 max-w-56 text-center type-h2 tracking-[0.3em] tabular-nums"
          value={code}
          aria-invalid={error === 'shape' || error === 'LIVE_EVENT_CODE_INVALID' ? true : undefined}
          onChange={(change) => setCode(change.target.value)}
        />
      </div>
      <Button type="submit" size="lg" className="w-fit" disabled={busy}>
        {busy ? t('submitting') : t('submit')}
      </Button>
      {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
    </form>
  );
}
