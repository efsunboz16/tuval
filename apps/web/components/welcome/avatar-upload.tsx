'use client';

import { PROFILE_MEDIA_MAX_BYTES, PROFILE_MEDIA_TYPES, type ProfileMediaType } from '@tuval/shared';
import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type ChangeEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';

type UploadError = 'wrongType' | 'tooLarge' | 'unreadable' | 'tooMany' | 'failed';
type Status = { kind: 'idle' | 'uploading' | 'saved' } | { kind: 'error'; error: UploadError };

function isAcceptedType(type: string): type is ProfileMediaType {
  return PROFILE_MEDIA_TYPES.some((accepted) => accepted === type);
}

/**
 * Upload flow (ARCHITECTURE.md §7–8.3): ask the API for a presigned PUT, send the file
 * straight to storage, then let the API check and process it. The file never passes
 * through our servers' request bodies.
 */
async function uploadAvatar(
  file: File,
  mime: ProfileMediaType,
): Promise<{ url: string } | { error: UploadError }> {
  const ticketRes = await api.me.media['upload-url'].$post({
    json: { purpose: 'avatar', mime, bytes: file.size },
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

  const done = await api.me.media.complete.$post({ json: { purpose: 'avatar', key: ticket.key } });
  // Read the status as a plain number: the typed client only knows the documented ones.
  const status: number = done.status;
  if (status === 422) return { error: 'unreadable' };
  if (status === 429) return { error: 'tooMany' };
  if (!done.ok) return { error: 'failed' };
  const { avatarUrl } = await done.json();
  return avatarUrl ? { url: avatarUrl } : { error: 'failed' };
}

interface AvatarUploadProps {
  initialUrl: string | null;
  initials: string;
}

export function AvatarUpload({ initialUrl, initials }: AvatarUploadProps) {
  const t = useTranslations('welcome.avatar');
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
    if (!isAcceptedType(mime)) {
      setStatus({ kind: 'error', error: 'wrongType' });
      return;
    }
    if (file.size > PROFILE_MEDIA_MAX_BYTES) {
      setStatus({ kind: 'error', error: 'tooLarge' });
      return;
    }

    setStatus({ kind: 'uploading' });
    const result = await uploadAvatar(file, mime).catch(() => ({ error: 'failed' as const }));
    if ('error' in result) {
      setStatus({ kind: 'error', error: result.error });
      return;
    }
    setUrl(result.url);
    setStatus({ kind: 'saved' });
    // The header shows the avatar too.
    router.refresh();
  }

  const uploading = status.kind === 'uploading';

  return (
    <div className="grid gap-3">
      <p id={`${inputId}-label`} className="type-label">
        {t('label')}
      </p>
      <div className="flex items-center gap-4">
        <Avatar className="size-20">
          {url ? <AvatarImage src={url} alt={t('previewAlt')} /> : null}
          <AvatarFallback className="type-h3">{initials}</AvatarFallback>
        </Avatar>
        {/* The file input is the one real control (keyboard and screen readers reach it);
            the label next to it is what sighted users see and click. */}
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
        {t('hint')}
      </p>
      {status.kind === 'error' ? (
        <FormMessage tone="error">{t(`errors.${status.error}`)}</FormMessage>
      ) : null}
      {status.kind === 'saved' ? <FormMessage tone="success">{t('saved')}</FormMessage> : null}
    </div>
  );
}
