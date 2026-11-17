'use client';

import {
  ARTWORK_MAX_BYTES,
  ARTWORK_MAX_PIXELS,
  ARTWORK_UPLOAD_TYPES,
  ARTWORK_VISIBILITIES,
  MEDIUMS,
  type ArtworkUploadType,
  type ArtworkVisibility,
  type Medium,
  type OwnArtwork,
} from '@tuval/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { CheckboxField, FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { fieldClassName } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';

/**
 * Development-only artwork upload (ROADMAP 4.5), the phone's flow from a browser:
 * draft → presigned PUT straight to storage → complete → wait for the pipeline.
 * Imported only by a `page.dev.tsx`, so it is left out of builds without DEV_WEB_UPLOAD.
 */

const POLL_INTERVAL_MS = 1500;
const POLL_TIMEOUT_MS = 90_000;

type UploadError =
  | 'noFile'
  | 'wrongType'
  | 'tooLarge'
  | 'unreadable'
  | 'consent'
  | 'rejected'
  | 'uploadFailed'
  | 'processingFailed'
  | 'timeout'
  | 'failed';

type Step = 'measuring' | 'drafting' | 'uploading' | 'processing';

type Status =
  | { kind: 'idle' }
  | { kind: 'working'; step: Step }
  | { kind: 'error'; error: UploadError }
  | { kind: 'ready'; artwork: OwnArtwork };

class UploadFailure extends Error {
  constructor(readonly reason: UploadError) {
    super(reason);
  }
}

function isAcceptedType(type: string): type is ArtworkUploadType {
  return ARTWORK_UPLOAD_TYPES.some((accepted) => accepted === type);
}

async function measure(file: File): Promise<{ width: number; height: number; sha256: string }> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new UploadFailure('unreadable');
  });
  const { width, height } = bitmap;
  bitmap.close();
  if (width * height > ARTWORK_MAX_PIXELS) throw new UploadFailure('tooLarge');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return { width, height, sha256 };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntilProcessed(id: string): Promise<OwnArtwork> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const res = await api.me.artworks[':id'].$get({ param: { id } });
    if (res.ok) {
      const artwork = await res.json();
      if (artwork.status === 'ready') return artwork;
      if (artwork.status === 'failed') throw new UploadFailure('processingFailed');
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new UploadFailure('timeout');
}

interface Fields {
  title: string;
  medium: Medium;
  visibility: ArtworkVisibility;
  publicConsent: boolean;
}

export function DevArtworkUpload({ portfolioHref }: { portfolioHref: string }) {
  const t = useTranslations('devUpload');
  const tMedium = useTranslations('art.medium');
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<Fields>({
    title: '',
    medium: 'suluboya',
    visibility: 'profile',
    publicConsent: false,
  });
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  async function upload(chosen: File, mime: ArtworkUploadType) {
    setStatus({ kind: 'working', step: 'measuring' });
    const measured = await measure(chosen);

    setStatus({ kind: 'working', step: 'drafting' });
    const draft = await api.artworks.drafts.$post({
      json: {
        title: fields.title.trim(),
        medium: fields.medium,
        visibility: fields.visibility,
        ...(fields.visibility === 'public' ? { publicConsent: fields.publicConsent } : {}),
        file: { mime, bytes: chosen.size, ...measured },
      },
    });
    if (!draft.ok) throw new UploadFailure('rejected');
    const ticket = await draft.json();

    setStatus({ kind: 'working', step: 'uploading' });
    const put = await fetch(ticket.upload.url, {
      method: ticket.upload.method,
      headers: ticket.upload.headers,
      body: chosen,
    });
    if (!put.ok) throw new UploadFailure('uploadFailed');

    const done = await api.artworks[':id'].complete.$post({ param: { id: ticket.artwork.id } });
    if (!done.ok) throw new UploadFailure('uploadFailed');

    setStatus({ kind: 'working', step: 'processing' });
    return waitUntilProcessed(ticket.artwork.id);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return setStatus({ kind: 'error', error: 'noFile' });
    if (!isAcceptedType(file.type)) return setStatus({ kind: 'error', error: 'wrongType' });
    if (file.size > ARTWORK_MAX_BYTES) return setStatus({ kind: 'error', error: 'tooLarge' });
    if (fields.visibility === 'public' && !fields.publicConsent) {
      return setStatus({ kind: 'error', error: 'consent' });
    }

    try {
      const artwork = await upload(file, file.type);
      setStatus({ kind: 'ready', artwork });
    } catch (error) {
      setStatus({
        kind: 'error',
        error: error instanceof UploadFailure ? error.reason : 'failed',
      });
    }
  }

  const working = status.kind === 'working';
  const preview =
    status.kind === 'ready'
      ? (status.artwork.image?.variants.find((v) => v.format === 'webp' && v.width >= 640) ??
        status.artwork.image?.variants.at(-1))
      : undefined;

  return (
    <div data-slot="dev-artwork-upload" className="grid gap-6">
      <form className="grid gap-5" noValidate onSubmit={(event) => void onSubmit(event)}>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-file`}>{t('file')}</Label>
          <input
            id={`${id}-file`}
            type="file"
            accept={ARTWORK_UPLOAD_TYPES.join(',')}
            className="type-body file:mr-3 file:rounded-control file:border file:border-input file:bg-background file:px-3 file:py-1.5"
            aria-describedby={`${id}-file-hint`}
            disabled={working}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
          <p id={`${id}-file-hint`} className="text-muted-foreground type-label-info">
            {t('fileHint')}
          </p>
        </div>

        <TextField
          id={`${id}-title`}
          label={t('fieldTitle')}
          value={fields.title}
          required
          maxLength={120}
          disabled={working}
          className="h-11"
          onChange={(event) => setFields({ ...fields, title: event.target.value })}
        />

        <div className="grid gap-2">
          <Label htmlFor={`${id}-medium`}>{t('medium')}</Label>
          <select
            id={`${id}-medium`}
            className={`${fieldClassName} h-11`}
            value={fields.medium}
            disabled={working}
            onChange={(event) => setFields({ ...fields, medium: event.target.value as Medium })}
          >
            {MEDIUMS.map((medium) => (
              <option key={medium} value={medium}>
                {tMedium(medium)}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-2">
          <Label htmlFor={`${id}-visibility`}>{t('visibility')}</Label>
          <select
            id={`${id}-visibility`}
            className={`${fieldClassName} h-11`}
            value={fields.visibility}
            disabled={working}
            onChange={(event) =>
              setFields({ ...fields, visibility: event.target.value as ArtworkVisibility })
            }
          >
            {ARTWORK_VISIBILITIES.map((visibility) => (
              <option key={visibility} value={visibility}>
                {t(`visibilities.${visibility}`)}
              </option>
            ))}
          </select>
        </div>

        {fields.visibility === 'public' ? (
          <CheckboxField
            id={`${id}-consent`}
            checked={fields.publicConsent}
            onCheckedChange={(checked) => setFields({ ...fields, publicConsent: checked })}
          >
            {t('publicConsent')}
          </CheckboxField>
        ) : null}

        <div>
          <Button type="submit" disabled={working || fields.title.trim() === ''}>
            {working ? t('submitting') : t('submit')}
          </Button>
        </div>
      </form>

      <div aria-live="polite" className="grid gap-4">
        {status.kind === 'working' ? (
          <p role="status" className="type-label-info text-muted-foreground">
            {t(`steps.${status.step}`)}
          </p>
        ) : null}
        {status.kind === 'error' ? (
          <FormMessage tone="error">{t(`errors.${status.error}`)}</FormMessage>
        ) : null}
        {status.kind === 'ready' ? (
          <>
            <FormMessage tone="success">{t('ready', { title: status.artwork.title })}</FormMessage>
            {preview ? (
              // Already a processed variant from our storage; next/image is not used for art.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={preview.url}
                alt={status.artwork.title}
                width={preview.width}
                className="h-auto max-h-[60vh] w-auto max-w-full object-contain"
                style={{ aspectRatio: status.artwork.image?.aspectRatio }}
              />
            ) : null}
            <p>
              <Link href={portfolioHref} className="underline underline-offset-4">
                {t('viewPortfolio')}
              </Link>
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}
