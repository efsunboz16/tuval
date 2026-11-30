'use client';

import { LIVE_EVENT_TITLE_MAX, LIVE_EVENT_TYPES, type LiveEventType } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { clubLiveEventEditPath } from '@/lib/live-event-paths';

/**
 * Starts a live event (ROADMAP 11.1): the wizard's first step, its type and title, makes
 * the draft; the rest of the wizard opens on it. The type is fixed from here on.
 */
export function NewLiveEventForm({ slug }: { slug: string }) {
  const t = useTranslations('clubs.manageLiveEvents');
  const tType = useTranslations('liveEvents');
  const id = useId();
  const router = useRouter();
  const [type, setType] = useState<LiveEventType>('live_drawing');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'title' | 'tooMany' | 'generic' | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed === '') return setError('title');
    setBusy(true);
    setError(null);
    const res = await api.clubs[':slug']['live-events'].$post({
      param: { slug },
      json: { type, title: trimmed },
    });
    if (res.status === 201) {
      const created = await res.json();
      router.push(clubLiveEventEditPath(slug, created.id));
      return;
    }
    setBusy(false);
    const status: number = res.status;
    setError(status === 429 ? 'tooMany' : 'generic');
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void onSubmit(event)}>
      <fieldset className="grid gap-3">
        <legend className="mb-2 type-label">{t('form.type')}</legend>
        <div className="grid max-w-xl gap-px border border-cetvel bg-cetvel">
          {LIVE_EVENT_TYPES.map((item) => (
            <label
              key={item}
              className="grid cursor-pointer gap-2 bg-background p-4 has-[:checked]:shadow-[inset_0_-3px_0_var(--color-kadmiyum)] has-[:focus-visible]:focus-ring"
            >
              <span className="flex items-center gap-3 type-title">
                <input
                  type="radio"
                  name={`${id}-type`}
                  className="size-4 accent-payne"
                  checked={type === item}
                  onChange={() => setType(item)}
                />
                {tType(`type.${item}`)}
              </span>
              <span className="type-label-info text-muted-foreground">
                {tType(`typeHint.${item}`)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,28rem)_auto] sm:items-end">
        <TextField
          id={`${id}-title`}
          label={t('form.title')}
          maxLength={LIVE_EVENT_TITLE_MAX}
          autoComplete="off"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          error={error === 'title' ? t('form.titleRequired') : undefined}
        />
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? t('form.starting') : t('form.start')}
          </Button>
        </div>
      </div>
      {error === 'tooMany' || error === 'generic' ? (
        <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>
      ) : null}
    </form>
  );
}
