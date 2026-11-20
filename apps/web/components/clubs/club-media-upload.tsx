'use client';

import {
  PROFILE_MEDIA_MAX_BYTES,
  PROFILE_MEDIA_TYPES,
  type ClubMediaPurpose,
  type ProfileMediaType,
} from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type ChangeEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

type UploadError = 'wrongType' | 'tooLarge' | 'unreadable' | 'tooMany' | 'failed';
type Status = { kind: 'idle' | 'uploading' | 'saved' } | { kind: 'error'; error: UploadError };

function isAcceptedType(type: string): type is ProfileMediaType {
  return PROFILE_MEDIA_TYPES.some((accepted) => accepted === type);
}

/**
 * The profile image flow for a club (ARCHITECTURE.md §7–8.3): a presigned PUT straight to
 * storage, then the API checks and processes the file. It never passes through our
 * servers' request bodies.
 */
async function upload(
  slug: string,
  purpose: ClubMediaPurpose,
  file: File,
  mime: ProfileMediaType,
): Promise<{ url: string } | { error: UploadError }> {
  const media = api.clubs[':slug'].media;
  const ticketRes = await media['upload-url'].$post({
    param: { slug },
    json: { purpose, mime, bytes: file.size },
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

  const done = await media.complete.$post({ param: { slug }, json: { purpose, key: ticket.key } });
  // Read the status as a plain number: the typed client only knows the documented ones.
  const status: number = done.status;
  if (status === 422) return { error: 'unreadable' };
  if (status === 429) return { error: 'tooMany' };
  if (!done.ok) return { error: 'failed' };
  const club = await done.json();
  const url = purpose === 'logo' ? club.logoUrl : club.coverUrl;
  return url ? { url } : { error: 'failed' };
}

interface ClubMediaUploadProps {
  slug: string;
  purpose: ClubMediaPurpose;
  initialUrl: string | null;
}

/** One image of the club, its preview at the shape it is cropped to, and a file input. */
export function ClubMediaUpload({ slug, purpose, initialUrl }: ClubMediaUploadProps) {
  const t = useTranslations('clubs.media');
  const router = useRouter();
  const inputId = useId();
  const [url, setUrl] = useState(initialUrl);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  async function onChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Allow choosing the same file again after an error.
    event.target.value = '';
    if (!file) return;
    const mime = file.type;
    if (!isAcceptedType(mime)) return setStatus({ kind: 'error', error: 'wrongType' });
    if (file.size > PROFILE_MEDIA_MAX_BYTES) {
      return setStatus({ kind: 'error', error: 'tooLarge' });
    }

    setStatus({ kind: 'uploading' });
    const result = await upload(slug, purpose, file, mime).catch(() => ({
      error: 'failed' as const,
    }));
    if ('error' in result) return setStatus({ kind: 'error', error: result.error });
    setUrl(result.url);
    setStatus({ kind: 'saved' });
    router.refresh();
  }

  const uploading = status.kind === 'uploading';
  const label = purpose === 'logo' ? t('logo') : t('cover');

  return (
    <div data-slot={`club-${purpose}-upload`} className="grid gap-3">
      <p id={`${inputId}-label`} className="type-label">
        {label}
      </p>
      <div
        className={cn(
          'grid place-items-center overflow-hidden border border-cetvel bg-gesso',
          purpose === 'logo' ? 'aspect-square w-28' : 'aspect-[3/1] w-full max-w-xl',
        )}
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={t('previewAlt')} className="size-full object-cover" />
        ) : null}
      </div>
      <div>
        {/* The file input is the one real control (keyboard and screen readers reach it);
            the label is what sighted users see and click. */}
        <input
          id={inputId}
          type="file"
          accept={PROFILE_MEDIA_TYPES.join(',')}
          className="peer sr-only"
          aria-labelledby={`${inputId}-label`}
          aria-describedby={`${inputId}-hint`}
          disabled={uploading}
          onChange={(event) => void onChange(event)}
        />
        <label
          htmlFor={inputId}
          className={cn(
            buttonVariants({ variant: 'outline' }),
            'peer-focus-visible:ring-ring/50 cursor-pointer peer-disabled:pointer-events-none peer-disabled:opacity-50 peer-focus-visible:ring-[3px]',
          )}
        >
          {uploading ? t('uploading') : url ? t('change') : t('choose')}
        </label>
      </div>
      <p id={`${inputId}-hint`} className="text-muted-foreground type-label-info">
        {purpose === 'logo' ? t('logoHint') : t('coverHint')}
      </p>
      {status.kind === 'error' ? (
        <FormMessage tone="error">{t(`errors.${status.error}`)}</FormMessage>
      ) : null}
      {status.kind === 'saved' ? <FormMessage tone="success">{t('saved')}</FormMessage> : null}
    </div>
  );
}
