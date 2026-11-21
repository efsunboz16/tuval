'use client';

import {
  POST_COVER_SIZE,
  PROFILE_MEDIA_MAX_BYTES,
  PROFILE_MEDIA_TYPES,
  type ManagedCompetition,
  type ProfileMediaType,
} from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useId, useState, type ChangeEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

type UploadError = 'wrongType' | 'tooLarge' | 'unreadable' | 'tooMany' | 'failed';

const isAccepted = (type: string): type is ProfileMediaType =>
  PROFILE_MEDIA_TYPES.some((accepted) => accepted === type);

/** The profile image flow for a competition's cover: presigned PUT, then the API re-encodes it. */
async function uploadCover(
  id: string,
  file: File,
): Promise<ManagedCompetition | { error: UploadError }> {
  const mime = file.type;
  if (!isAccepted(mime)) return { error: 'wrongType' };
  if (file.size > PROFILE_MEDIA_MAX_BYTES) return { error: 'tooLarge' };
  try {
    const media = api.competitions[':id'].media;
    const ticketRes = await media['upload-url'].$post({
      param: { id },
      json: { mime, bytes: file.size },
    });
    if (ticketRes.status === 429) return { error: 'tooMany' };
    if (!ticketRes.ok) return { error: 'failed' };
    const ticket = await ticketRes.json();
    const put = await fetch(ticket.url, {
      method: ticket.method,
      headers: ticket.headers,
      body: file,
    });
    if (!put.ok) return { error: 'failed' };
    const done = await media.complete.$post({ param: { id }, json: { key: ticket.key } });
    const status: number = done.status;
    if (status === 422) return { error: 'unreadable' };
    if (status === 429) return { error: 'tooMany' };
    if (done.status !== 200) return { error: 'failed' };
    return await done.json();
  } catch {
    return { error: 'failed' };
  }
}

/**
 * A competition's cover (ROADMAP 6.7): cropped to POST_COVER_SIZE on the server, shown at
 * that shape. Each change is saved at once and hands back the competition's new version.
 */
export function CompetitionCover({
  competition,
  disabled,
  onChange,
}: {
  competition: ManagedCompetition;
  disabled: boolean;
  onChange: (competition: ManagedCompetition) => void;
}) {
  const t = useTranslations('clubs.competitionWizard.cover');
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UploadError | null>(null);
  const url = competition.coverUrl;

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    const result = await uploadCover(competition.id, file);
    setBusy(false);
    if ('error' in result) return setError(result.error);
    onChange(result);
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await api.competitions[':id'].$patch({
      param: { id: competition.id },
      json: { expectedUpdatedAt: competition.updatedAt, cover: null },
    });
    setBusy(false);
    if (res.status !== 200) return setError('failed');
    onChange(await res.json());
  }

  return (
    <div data-slot="competition-cover-upload" className="grid gap-3">
      <p id={`${inputId}-label`} className="type-label">
        {t('label')}
      </p>
      <div className="aspect-[16/10] w-full max-w-md overflow-hidden border border-cetvel bg-gesso">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a processed cover from our bucket
          <img
            src={url}
            alt={t('previewAlt')}
            width={POST_COVER_SIZE.width}
            height={POST_COVER_SIZE.height}
            className="size-full object-cover"
          />
        ) : null}
      </div>
      {disabled ? null : (
        <>
          <div className="flex flex-wrap gap-2">
            <input
              id={inputId}
              type="file"
              accept={PROFILE_MEDIA_TYPES.join(',')}
              className="peer sr-only"
              aria-labelledby={`${inputId}-label`}
              aria-describedby={`${inputId}-hint`}
              disabled={busy}
              onChange={(event) => void onFile(event)}
            />
            <label
              htmlFor={inputId}
              className={cn(
                buttonVariants({ variant: 'outline', size: 'sm' }),
                'peer-focus-visible:ring-ring/50 cursor-pointer peer-disabled:pointer-events-none peer-disabled:opacity-50 peer-focus-visible:ring-[3px]',
              )}
            >
              {busy ? t('uploading') : url ? t('change') : t('choose')}
            </label>
            {url ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void remove()}
              >
                {t('remove')}
              </Button>
            ) : null}
          </div>
          <p id={`${inputId}-hint`} className="type-label-info text-muted-foreground">
            {t('hint')}
          </p>
        </>
      )}
      {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
    </div>
  );
}
