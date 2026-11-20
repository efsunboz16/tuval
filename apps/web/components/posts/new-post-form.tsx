'use client';

import { CLUB_POST_TYPES, POST_TITLE_MAX, type ClubPostType } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { clubPostEditPath } from '@/lib/club-paths';
import { cn } from '@/lib/utils';

/**
 * Starts a post (ROADMAP 6.5): its type and title make the draft, then the editor opens.
 * Everything else is written there and saved as it is written.
 */
export function NewPostForm({ slug }: { slug: string }) {
  const t = useTranslations('clubs.managePosts');
  const tType = useTranslations('post.type');
  const id = useId();
  const router = useRouter();
  const [type, setType] = useState<ClubPostType>('news');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'title' | 'tooMany' | 'generic' | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed === '') return setError('title');
    setBusy(true);
    setError(null);
    const res = await api.clubs[':slug'].posts.$post({
      param: { slug },
      json: { type, title: trimmed },
    });
    if (res.status === 201) {
      const post = await res.json();
      router.push(clubPostEditPath(slug, post.id));
      return;
    }
    setBusy(false);
    const status: number = res.status;
    setError(status === 429 ? 'tooMany' : 'generic');
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={(event) => void onSubmit(event)}>
      <fieldset className="grid gap-2">
        <legend className="mb-2 type-label">{t('form.type')}</legend>
        <div className="grid rounded-control border border-input sm:grid-cols-3">
          {CLUB_POST_TYPES.map((item, index) => (
            <label
              key={item}
              htmlFor={`${id}-type-${item}`}
              className={cn(
                'flex cursor-pointer items-start gap-3 px-4 py-3 has-[:focus-visible]:focus-ring',
                index > 0 && 'border-input max-sm:border-t sm:border-l',
              )}
            >
              <input
                id={`${id}-type-${item}`}
                type="radio"
                name={`${id}-type`}
                value={item}
                checked={type === item}
                aria-describedby={`${id}-type-${item}-hint`}
                className="mt-1 size-4 accent-payne"
                onChange={() => setType(item)}
              />
              <span className="grid gap-0.5">
                <span className="type-label">{tType(item)}</span>
                <span
                  id={`${id}-type-${item}-hint`}
                  className="type-label-info text-muted-foreground"
                >
                  {t(`form.typeHint.${item}`)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <TextField
        id={`${id}-title`}
        label={t('form.title')}
        maxLength={POST_TITLE_MAX}
        autoComplete="off"
        className="max-w-xl"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        error={error === 'title' ? t('form.titleRequired') : undefined}
      />

      {error === 'tooMany' || error === 'generic' ? (
        <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>
      ) : null}
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? t('form.starting') : t('form.start')}
        </Button>
      </div>
    </form>
  );
}
