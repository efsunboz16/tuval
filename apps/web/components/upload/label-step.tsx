'use client';

import {
  ARTWORK_VISIBILITIES,
  checkDraft,
  DRAFT_FIELDS,
  MEDIUMS,
  SURFACES,
  type DraftField,
  type DraftValues,
  type Medium,
  type Surface,
} from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { CheckboxField, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { fieldClassName } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { LabelDraft } from '@/lib/artwork-upload';
import type { PreparedImage } from '@/lib/event-photo';
import { cn } from '@/lib/utils';

/**
 * The wall label of a new work (ROADMAP 12.1): the app's fields and rules (`checkDraft`,
 * shared), worded as the web's edit form. It comes before digitizing.
 */
export function LabelStep({
  frame,
  values,
  onChange,
  onBack,
  onReady,
}: {
  frame: PreparedImage;
  values: DraftValues;
  onChange: (values: DraftValues) => void;
  onBack: () => void;
  onReady: (label: LabelDraft) => void;
}) {
  const t = useTranslations('webUpload.label');
  const tEdit = useTranslations('panelArtworks.edit');
  const tVisibility = useTranslations('panelArtworks.visibility');
  const tMedium = useTranslations('art.medium');
  const tSurface = useTranslations('art.surface');
  const id = useId();
  const [errors, setErrors] = useState<ReadonlySet<DraftField>>(new Set());

  const set = <K extends keyof DraftValues>(key: K, value: DraftValues[K]) => {
    onChange({ ...values, [key]: value });
    // A field being fixed stops being marked; the rest wait for the next "Devam".
    if (errors.has(key as DraftField)) {
      setErrors((current) => new Set([...current].filter((field) => field !== key)));
    }
  };
  const errorText = (field: DraftField) => (errors.has(field) ? t(`errors.${field}`) : undefined);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = checkDraft(values);
    if (!result.ok) {
      setErrors(new Set(result.fields));
      // The first wrong field, in the order they appear.
      const first = DRAFT_FIELDS.find((field) => result.fields.includes(field));
      document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    setErrors(new Set());
    onReady(result.draft);
  }

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-start">
      <div className="flex items-center justify-center bg-muted p-3 md:sticky md:top-24">
        {/* The photo as it will go: a local copy, never cropped. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
        <img
          src={frame.url}
          alt={t('photoAlt')}
          width={frame.file.width}
          height={frame.file.height}
          className="max-h-[60vh] w-auto max-w-full object-contain"
        />
      </div>

      <form noValidate className="grid gap-5" onSubmit={submit}>
        <TextField
          id={`${id}-title`}
          label={tEdit('title')}
          required
          maxLength={120}
          value={values.title}
          onChange={(event) => set('title', event.target.value)}
          error={errorText('title')}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-medium`}>{tEdit('medium')}</Label>
            <select
              id={`${id}-medium`}
              className={cn(fieldClassName, 'h-11')}
              value={values.medium ?? ''}
              aria-invalid={errors.has('medium') ? true : undefined}
              aria-describedby={errors.has('medium') ? `${id}-medium-error` : undefined}
              onChange={(event) =>
                set('medium', event.target.value === '' ? null : (event.target.value as Medium))
              }
            >
              <option value="">{t('mediumChoose')}</option>
              {MEDIUMS.map((medium) => (
                <option key={medium} value={medium}>
                  {tMedium(medium)}
                </option>
              ))}
            </select>
            {errors.has('medium') ? (
              <p id={`${id}-medium-error`} className="text-destructive type-label-info">
                {errorText('medium')}
              </p>
            ) : null}
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-surface`}>{tEdit('surface')}</Label>
            <select
              id={`${id}-surface`}
              className={cn(fieldClassName, 'h-11')}
              value={values.surface ?? ''}
              onChange={(event) =>
                set('surface', event.target.value === '' ? null : (event.target.value as Surface))
              }
            >
              <option value="">{tEdit('surfaceNone')}</option>
              {SURFACES.map((surface) => (
                <option key={surface} value={surface}>
                  {tSurface(surface)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <TextField
          id={`${id}-year`}
          label={tEdit('year')}
          inputMode="numeric"
          className="max-w-32"
          value={values.year}
          onChange={(event) => set('year', event.target.value)}
          error={errorText('year')}
        />

        <fieldset className="grid gap-2">
          <legend className="type-label">{tEdit('dimensions')}</legend>
          <p className="text-muted-foreground type-label-info">{t('dimensionsHint')}</p>
          <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
            {(['heightCm', 'widthCm'] as const).map((field) => (
              <TextField
                key={field}
                id={`${id}-${field}`}
                label={tEdit(field)}
                inputMode="decimal"
                value={values[field]}
                onChange={(event) => set(field, event.target.value)}
                error={errorText(field)}
              />
            ))}
          </div>
        </fieldset>

        <TextField
          id={`${id}-tags`}
          label={tEdit('tags')}
          hint={tEdit('tagsHint')}
          value={values.tags}
          onChange={(event) => set('tags', event.target.value)}
          error={errorText('tags')}
        />

        <fieldset className="grid gap-2">
          <legend className="type-label">{tEdit('visibility')}</legend>
          {ARTWORK_VISIBILITIES.map((option, index) => (
            <label
              key={option}
              className="has-checked:border-foreground has-focus-visible:focus-ring flex cursor-pointer items-start gap-3 rounded-control border p-3"
            >
              <input
                id={index === 0 ? `${id}-visibility` : undefined}
                type="radio"
                name={`${id}-visibility`}
                value={option}
                checked={values.visibility === option}
                onChange={() => set('visibility', option)}
                className="mt-1 accent-(--color-payne)"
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

        {values.visibility === 'public' ? (
          <CheckboxField
            id={`${id}-publicConsent`}
            checked={values.publicConsent}
            onCheckedChange={(checked) => set('publicConsent', checked)}
            error={errorText('publicConsent')}
          >
            {tEdit('publicConsent')}
          </CheckboxField>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
          <Button type="submit" size="lg">
            {t('submit')}
          </Button>
          <Button type="button" variant="ghost" onClick={onBack}>
            {t('otherPhoto')}
          </Button>
        </div>
      </form>
    </div>
  );
}
