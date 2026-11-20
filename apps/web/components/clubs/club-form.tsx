'use client';

import {
  CLUB_CITY_MAX,
  CLUB_DESCRIPTION_MAX,
  CLUB_JOIN_POLICIES,
  CLUB_NAME_MAX,
  CLUB_SCHOOL_NAME_MAX,
  CLUB_VISIBILITIES,
  createClubSchema,
  SCHOOL_TYPES,
  updateClubSchema,
  type ClubDetail,
  type ErrorBody,
} from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { fieldClassName } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { clubPath } from '@/lib/club-paths';
import { cn } from '@/lib/utils';

/**
 * A club's details (ROADMAP 6.2): the form of /kulupler/yeni and of the club's settings.
 * Checked with the API's own schema before sending; the API checks again, and decides
 * who may.
 */

interface Values {
  name: string;
  schoolName: string;
  schoolType: string;
  city: string;
  description: string;
  visibility: string;
  joinPolicy: string;
}

const FIELDS = ['name', 'schoolName', 'schoolType', 'city', 'description'] as const;
type Field = (typeof FIELDS)[number];
const isField = (value: unknown): value is Field => FIELDS.some((field) => field === value);

type FormError = 'invalid' | 'emailNotVerified' | 'tooManyRequests' | 'tooManySaves' | 'generic';
type Status = { kind: 'idle' | 'saved' } | { kind: 'error'; error: FormError };

function valuesOf(club: ClubDetail | null): Values {
  return {
    name: club?.name ?? '',
    schoolName: club?.schoolName ?? '',
    schoolType: club?.schoolType ?? '',
    city: club?.city ?? '',
    description: club?.description ?? '',
    visibility: club?.visibility ?? 'public',
    joinPolicy: club?.joinPolicy ?? 'invite_only',
  };
}

async function errorCodeOf(res: Response): Promise<string | null> {
  try {
    return ((await res.json()) as ErrorBody).error.code;
  } catch {
    return null;
  }
}

/** `club`: the club being edited; without it, a new one is made. */
export function ClubForm({ club = null }: { club?: ClubDetail | null }) {
  const t = useTranslations('clubs');
  const id = useId();
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ defaultValues: valuesOf(club) });

  const errorText = (field: Field) =>
    errors[field]
      ? field === 'description'
        ? t('form.errors.description', { max: CLUB_DESCRIPTION_MAX })
        : t(`form.errors.${field}`)
      : undefined;

  async function onSubmit(values: Values) {
    setStatus({ kind: 'idle' });
    clearErrors();
    const parsed = (club ? updateClubSchema : createClubSchema).safeParse(values);
    if (!parsed.success) {
      let first = true;
      for (const issue of parsed.error.issues) {
        const [field] = issue.path;
        if (isField(field)) setError(field, { type: 'invalid' }, { shouldFocus: first });
        first = false;
      }
      return setStatus({ kind: 'error', error: 'invalid' });
    }

    const res = club
      ? await api.clubs[':slug'].$patch({ param: { slug: club.slug }, json: parsed.data })
      : await api.clubs.$post({ json: createClubSchema.parse(values) });
    if (res.ok) {
      const saved = await res.json();
      if (club) {
        setStatus({ kind: 'saved' });
        router.refresh();
      } else {
        router.push(clubPath(saved.slug));
      }
      return;
    }
    // Read the status as a plain number: the typed client only knows the documented ones.
    const code: number = res.status;
    if (code === 429) {
      return setStatus({ kind: 'error', error: club ? 'tooManySaves' : 'tooManyRequests' });
    }
    if (code === 403 && (await errorCodeOf(res)) === 'EMAIL_NOT_VERIFIED') {
      return setStatus({ kind: 'error', error: 'emailNotVerified' });
    }
    setStatus({ kind: 'error', error: code === 400 ? 'invalid' : 'generic' });
  }

  const busy = isSubmitting;

  return (
    <form
      noValidate
      className="grid gap-6"
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
    >
      <TextField
        id={`${id}-name`}
        label={t('form.name')}
        hint={club ? undefined : t('form.nameHint')}
        required
        maxLength={CLUB_NAME_MAX}
        autoComplete="off"
        error={errorText('name')}
        {...register('name')}
      />

      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <TextField
          id={`${id}-school`}
          label={t('form.schoolName')}
          hint={t('form.schoolNameHint')}
          required
          maxLength={CLUB_SCHOOL_NAME_MAX}
          autoComplete="organization"
          error={errorText('schoolName')}
          {...register('schoolName')}
        />
        <div className="grid content-start gap-2">
          <Label htmlFor={`${id}-type`}>{t('form.schoolType')}</Label>
          <select
            id={`${id}-type`}
            required
            aria-invalid={errors.schoolType ? true : undefined}
            aria-describedby={errors.schoolType ? `${id}-type-error` : undefined}
            className={cn(fieldClassName, 'h-10')}
            {...register('schoolType')}
          >
            <option value="" disabled>
              —
            </option>
            {SCHOOL_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`schoolType.${type}`)}
              </option>
            ))}
          </select>
          {errors.schoolType ? (
            <p id={`${id}-type-error`} className="text-destructive type-label-info">
              {errorText('schoolType')}
            </p>
          ) : null}
        </div>
      </div>

      <TextField
        id={`${id}-city`}
        label={t('form.city')}
        maxLength={CLUB_CITY_MAX}
        autoComplete="address-level2"
        error={errorText('city')}
        className="max-w-sm"
        {...register('city')}
      />

      <div className="grid gap-2">
        <Label htmlFor={`${id}-description`}>{t('form.description')}</Label>
        <Textarea
          id={`${id}-description`}
          maxLength={CLUB_DESCRIPTION_MAX}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={`${id}-description-hint`}
          {...register('description')}
        />
        <p
          id={`${id}-description-hint`}
          className={cn(
            'type-label-info',
            errors.description ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {errors.description
            ? errorText('description')
            : t('form.descriptionHint', { max: CLUB_DESCRIPTION_MAX })}
        </p>
      </div>

      <Choice
        legend={t('form.visibility.legend')}
        options={CLUB_VISIBILITIES.map((value) => ({
          value,
          label: t(`form.visibility.${value}`),
          hint: t(`form.visibility.${value}Hint`),
        }))}
        id={`${id}-visibility`}
        register={register('visibility')}
      />

      <Choice
        legend={t('form.joinPolicy.legend')}
        options={CLUB_JOIN_POLICIES.map((value) => ({
          value,
          label: t(`form.joinPolicy.${value}`),
          hint: t(`form.joinPolicy.${value}Hint`),
        }))}
        id={`${id}-join`}
        register={register('joinPolicy')}
      />

      {status.kind === 'error' ? (
        <FormMessage tone="error">{t(`form.errors.${status.error}`)}</FormMessage>
      ) : null}
      {status.kind === 'saved' ? <FormMessage tone="success">{t('form.saved')}</FormMessage> : null}

      <div>
        <Button type="submit" size="lg" disabled={busy}>
          {club
            ? busy
              ? t('form.saving')
              : t('form.save')
            : busy
              ? t('form.creating')
              : t('form.create')}
        </Button>
      </div>
    </form>
  );
}

/** Radio buttons as ruled rows: the label, and what the choice means under it. */
function Choice({
  legend,
  options,
  id,
  register,
}: {
  legend: string;
  options: { value: string; label: string; hint: string }[];
  id: string;
  register: ReturnType<ReturnType<typeof useForm<Values>>['register']>;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 type-label">{legend}</legend>
      <div className="grid rounded-control border border-input">
        {options.map((option, index) => (
          <label
            key={option.value}
            htmlFor={`${id}-${option.value}`}
            className={cn(
              'flex cursor-pointer items-start gap-3 px-4 py-3 has-[:focus-visible]:focus-ring',
              index > 0 && 'border-t border-input',
            )}
          >
            <input
              id={`${id}-${option.value}`}
              type="radio"
              value={option.value}
              aria-describedby={`${id}-${option.value}-hint`}
              className="mt-1 size-4 accent-payne"
              {...register}
            />
            <span className="grid gap-0.5">
              <span className="type-label">{option.label}</span>
              <span
                id={`${id}-${option.value}-hint`}
                className="type-label-info text-muted-foreground"
              >
                {option.hint}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
