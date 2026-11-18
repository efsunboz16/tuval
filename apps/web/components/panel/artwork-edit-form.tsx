'use client';

import {
  ARTWORK_VISIBILITIES,
  artworkUpdateSchema,
  MEDIUMS,
  SURFACES,
  type ArtworkUpdateInput,
  type ArtworkVisibility,
  type Medium,
  type OwnArtwork,
  type Surface,
} from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { CheckboxField, FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { fieldClassName } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * The wall label of one work, and who sees it (ROADMAP 4.8). Fields are typed as text;
 * the payload is checked with the API's own schema (artworkUpdateSchema) before sending.
 */

interface Values {
  title: string;
  description: string;
  year: string;
  medium: Medium;
  mediumNote: string;
  surface: Surface | '';
  heightCm: string;
  widthCm: string;
  depthCm: string;
  tags: string;
  visibility: ArtworkVisibility;
  publicConsent: boolean;
}

type Field = Exclude<keyof Values, 'medium' | 'surface'>;
const FIELDS: readonly Field[] = [
  'title',
  'description',
  'year',
  'mediumNote',
  'heightCm',
  'widthCm',
  'depthCm',
  'tags',
  'visibility',
  'publicConsent',
];
const isField = (value: unknown): value is Field => FIELDS.some((field) => field === value);

const text = (value: number | null) => (value === null ? '' : String(value));

function valuesOf(artwork: OwnArtwork): Values {
  return {
    title: artwork.title,
    description: artwork.description ?? '',
    year: text(artwork.year),
    medium: artwork.medium,
    mediumNote: artwork.mediumNote ?? '',
    surface: artwork.surface ?? '',
    // Turkish writes decimals with a comma.
    heightCm: text(artwork.heightCm).replace('.', ','),
    widthCm: text(artwork.widthCm).replace('.', ','),
    depthCm: text(artwork.depthCm).replace('.', ','),
    tags: artwork.tags.join(', '),
    visibility: artwork.visibility,
    publicConsent: false,
  };
}

/** "" is a cleared field; anything that is not a number stays NaN so the schema rejects it. */
function numberOf(value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  return trimmed === '' ? null : Number(trimmed);
}

function payloadOf(values: Values, artwork: OwnArtwork): ArtworkUpdateInput {
  const changedVisibility = values.visibility !== artwork.visibility;
  return {
    title: values.title,
    description: values.description,
    year: numberOf(values.year),
    medium: values.medium,
    mediumNote: values.mediumNote,
    surface: values.surface === '' ? null : values.surface,
    heightCm: numberOf(values.heightCm),
    widthCm: numberOf(values.widthCm),
    depthCm: numberOf(values.depthCm),
    tags: values.tags
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag !== ''),
    // Sent only when it changes: going public needs the consent given with the change.
    ...(changedVisibility ? { visibility: values.visibility } : {}),
    ...(changedVisibility && values.visibility === 'public'
      ? { publicConsent: values.publicConsent }
      : {}),
  };
}

type FormError = 'tooManyRequests' | 'notFound' | 'generic';

interface ArtworkEditFormProps {
  artwork: OwnArtwork;
  onSaved: (artwork: OwnArtwork) => void;
  onDelete: () => void;
}

export function ArtworkEditForm({ artwork, onSaved, onDelete }: ArtworkEditFormProps) {
  const t = useTranslations('panelArtworks.edit');
  const tVisibility = useTranslations('panelArtworks.visibility');
  const tMedium = useTranslations('art.medium');
  const tSurface = useTranslations('art.surface');
  const id = useId();
  const [formError, setFormError] = useState<FormError | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ defaultValues: valuesOf(artwork) });
  const visibility = useWatch({ control, name: 'visibility' });
  const needsConsent = visibility === 'public' && artwork.visibility !== 'public';

  const errorText = (field: Field) => (errors[field] ? t(`errors.${field}`) : undefined);

  async function onSubmit(values: Values) {
    setFormError(null);
    if (needsConsent && !values.publicConsent) {
      setError('publicConsent', { type: 'required' }, { shouldFocus: true });
      return;
    }
    const parsed = artworkUpdateSchema.safeParse(payloadOf(values, artwork));
    if (!parsed.success) {
      const fields = new Set(parsed.error.issues.map((issue) => issue.path[0]));
      let first = true;
      for (const field of FIELDS) {
        if (!fields.has(field) || !isField(field)) continue;
        setError(field, { type: 'invalid' }, { shouldFocus: first });
        first = false;
      }
      if (first) setFormError('generic');
      return;
    }

    const res = await api.artworks[':id'].$patch({
      param: { id: artwork.id },
      json: parsed.data,
    });
    if (res.ok) {
      onSaved(await res.json());
      return;
    }
    // Read the status as a plain number: the typed client only knows the documented ones.
    const status: number = res.status;
    if (status === 429) return setFormError('tooManyRequests');
    if (status === 404) return setFormError('notFound');
    const code = await res
      .json()
      .then((body) => ('error' in body ? body.error.code : null))
      .catch(() => null);
    if (code === 'PUBLIC_CONSENT_REQUIRED') {
      setError('publicConsent', { type: 'required' }, { shouldFocus: true });
    } else {
      setFormError('generic');
    }
  }

  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
    >
      {formError ? <FormMessage tone="error">{t(`errors.form.${formError}`)}</FormMessage> : null}

      <TextField
        id={`${id}-title`}
        label={t('title')}
        required
        maxLength={120}
        error={errorText('title')}
        {...register('title')}
      />

      <div className="grid gap-2">
        <Label htmlFor={`${id}-description`}>{t('descriptionField')}</Label>
        <Textarea
          id={`${id}-description`}
          maxLength={2000}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={errors.description ? `${id}-description-error` : undefined}
          {...register('description')}
        />
        {errors.description ? (
          <p id={`${id}-description-error`} className="text-destructive type-label-info">
            {errorText('description')}
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={`${id}-medium`}>{t('medium')}</Label>
          <select
            id={`${id}-medium`}
            className={cn(fieldClassName, 'h-11')}
            {...register('medium')}
          >
            {MEDIUMS.map((medium) => (
              <option key={medium} value={medium}>
                {tMedium(medium)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-surface`}>{t('surface')}</Label>
          <select
            id={`${id}-surface`}
            className={cn(fieldClassName, 'h-11')}
            {...register('surface')}
          >
            <option value="">{t('surfaceNone')}</option>
            {SURFACES.map((surface) => (
              <option key={surface} value={surface}>
                {tSurface(surface)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <TextField
        id={`${id}-medium-note`}
        label={t('mediumNote')}
        hint={t('mediumNoteHint')}
        maxLength={120}
        error={errorText('mediumNote')}
        {...register('mediumNote')}
      />

      <TextField
        id={`${id}-year`}
        label={t('year')}
        inputMode="numeric"
        className="max-w-32"
        error={errorText('year')}
        {...register('year')}
      />

      <fieldset className="grid gap-2">
        <legend className="type-label">{t('dimensions')}</legend>
        <p className="text-muted-foreground type-label-info">{t('dimensionsHint')}</p>
        <div className="grid grid-cols-3 gap-3">
          {(['heightCm', 'widthCm', 'depthCm'] as const).map((field) => (
            <TextField
              key={field}
              id={`${id}-${field}`}
              label={t(field)}
              inputMode="decimal"
              error={errorText(field)}
              {...register(field)}
            />
          ))}
        </div>
      </fieldset>

      <TextField
        id={`${id}-tags`}
        label={t('tags')}
        hint={t('tagsHint')}
        error={errorText('tags')}
        {...register('tags')}
      />

      <fieldset className="grid gap-2">
        <legend className="type-label">{t('visibility')}</legend>
        {ARTWORK_VISIBILITIES.map((option) => (
          <label
            key={option}
            className="has-checked:border-foreground has-focus-visible:focus-ring flex cursor-pointer items-start gap-3 rounded-control border p-3"
          >
            <input
              type="radio"
              value={option}
              className="mt-1 accent-(--color-payne)"
              {...register('visibility')}
            />
            <span className="grid gap-0.5">
              <span className="type-label">{tVisibility(`${option}.label`)}</span>
              <span className="text-muted-foreground type-label-info">
                {tVisibility(`${option}.hint`)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {needsConsent ? (
        <Controller
          control={control}
          name="publicConsent"
          render={({ field }) => (
            <CheckboxField
              id={`${id}-consent`}
              checked={field.value}
              onCheckedChange={field.onChange}
              error={errorText('publicConsent')}
            >
              {t('publicConsent')}
            </CheckboxField>
          )}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('saving') : t('save')}
        </Button>
        <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
          {t('delete')}
        </Button>
      </div>
    </form>
  );
}
