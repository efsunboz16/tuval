'use client';

import { COMPETITION_TITLE_MAX } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { clubCompetitionEditPath } from '@/lib/competition-paths';

/** Starts a competition (ROADMAP 6.7): its title makes the draft, then the wizard opens. */
export function NewCompetitionForm({ slug }: { slug: string }) {
  const t = useTranslations('clubs.manageCompetitions');
  const id = useId();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'title' | 'tooMany' | 'generic' | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed === '') return setError('title');
    setBusy(true);
    setError(null);
    const res = await api.clubs[':slug'].competitions.$post({
      param: { slug },
      json: { title: trimmed },
    });
    if (res.status === 201) {
      const competition = await res.json();
      router.push(clubCompetitionEditPath(slug, competition.id));
      return;
    }
    setBusy(false);
    const status: number = res.status;
    setError(status === 429 ? 'tooMany' : 'generic');
  }

  return (
    <form
      noValidate
      className="grid gap-4 sm:grid-cols-[minmax(0,28rem)_auto] sm:items-end"
      onSubmit={(event) => void onSubmit(event)}
    >
      <TextField
        id={`${id}-title`}
        label={t('form.title')}
        maxLength={COMPETITION_TITLE_MAX}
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
      {error === 'tooMany' || error === 'generic' ? (
        <div className="sm:col-span-2">
          <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>
        </div>
      ) : null}
    </form>
  );
}
