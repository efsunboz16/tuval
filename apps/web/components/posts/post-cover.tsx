'use client';

import { POST_COVER_SIZE } from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useId, useState, type ChangeEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import type { PostSaver } from '@/lib/post-saver';
import { POST_IMAGE_ACCEPT, uploadPostImage, type PostUploadError } from '@/lib/post-upload';
import { cn } from '@/lib/utils';

interface PostCoverProps {
  postId: string;
  url: string | null;
  saver: PostSaver;
  /** A new cover is set on the post; its address, for the preview here. */
  onUploaded: (url: string) => void;
}

/**
 * The post's cover (ROADMAP 6.5): cropped to POST_COVER_SIZE on the server, shown here at
 * that shape. Uploading or removing it changes the post, so it waits for the editor's
 * pending save and goes through the same queue.
 */
export function PostCover({ postId, url, saver, onUploaded }: PostCoverProps) {
  const t = useTranslations('clubs.postEditor.cover');
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PostUploadError | null>(null);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    await saver.flush();
    const result = await saver.exclusive(async () => {
      const uploaded = await uploadPostImage(postId, 'cover', file);
      // Within the queue: the next save starts from the cover's version.
      if (!('error' in uploaded)) saver.adoptVersion(uploaded.updatedAt);
      return uploaded;
    });
    setBusy(false);
    if ('error' in result) return setError(result.error);
    onUploaded(result.url);
  }

  async function remove() {
    setBusy(true);
    setError(null);
    await saver.flush();
    const ok = await saver
      .exclusive(async () => {
        const res = await api.posts[':id'].$patch({
          param: { id: postId },
          json: { expectedUpdatedAt: saver.version(), cover: null },
        });
        if (res.status !== 200) return false;
        saver.adopt(await res.json());
        return true;
      })
      .catch(() => false);
    setBusy(false);
    if (!ok) setError('failed');
  }

  return (
    <div data-slot="post-cover-upload" className="grid gap-3">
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
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          type="file"
          accept={POST_IMAGE_ACCEPT}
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
      {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
    </div>
  );
}
