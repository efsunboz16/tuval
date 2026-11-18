'use client';

import {
  PROFILE_BIO_MAX,
  PROFILE_LINKS_MAX,
  updateProfileSchema,
  type OwnProfile,
} from '@tuval/shared';
import { PlusIcon, XIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';

/**
 * /panel/profil (ROADMAP 4.8): the details a portfolio's Hero, About and Contact blocks
 * read. Checked with the API's own schema (updateProfileSchema) before sending.
 */

interface Values {
  firstName: string;
  lastName: string;
  title: string;
  bio: string;
  city: string;
  school: string;
  links: { label: string; url: string }[];
}

const FIELDS = ['firstName', 'lastName', 'title', 'bio', 'city', 'school'] as const;
type Field = (typeof FIELDS)[number];
const isField = (value: unknown): value is Field => FIELDS.some((field) => field === value);

function valuesOf(profile: OwnProfile): Values {
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    title: profile.title ?? '',
    bio: profile.bio ?? '',
    city: profile.city ?? '',
    school: profile.school ?? '',
    links: profile.links,
  };
}

type Status =
  { kind: 'idle' | 'saved' } | { kind: 'error'; error: 'invalid' | 'tooManyRequests' | 'generic' };

export function ProfileForm({ profile }: { profile: OwnProfile }) {
  const t = useTranslations('panelProfile.form');
  const id = useId();
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const {
    register,
    control,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ defaultValues: valuesOf(profile) });
  const links = useFieldArray({ control, name: 'links' });

  const errorText = (field: Field) => (errors[field] ? t(`errors.${field}`) : undefined);

  async function onSubmit(values: Values) {
    setStatus({ kind: 'idle' });
    clearErrors();
    const parsed = updateProfileSchema.safeParse({
      ...values,
      links: values.links.map((link) => ({ label: link.label, url: link.url.trim() })),
    });
    if (!parsed.success) {
      let first = true;
      for (const issue of parsed.error.issues) {
        const [field, index, part] = issue.path;
        if (isField(field)) {
          setError(field, { type: 'invalid' }, { shouldFocus: first });
        } else if (field === 'links' && typeof index === 'number') {
          setError(
            `links.${index}.${part === 'label' ? 'label' : 'url'}`,
            { type: 'invalid' },
            { shouldFocus: first },
          );
        }
        first = false;
      }
      return setStatus({ kind: 'error', error: 'invalid' });
    }

    const res = await api.me.profile.$patch({ json: parsed.data });
    if (res.ok) {
      setStatus({ kind: 'saved' });
      // The header shows the name; let the server components read it again.
      router.refresh();
      return;
    }
    // Read the status as a plain number: the typed client only knows the documented ones.
    const code: number = res.status;
    setStatus({ kind: 'error', error: code === 429 ? 'tooManyRequests' : 'generic' });
  }

  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id={`${id}-first`}
          label={t('firstName')}
          autoComplete="given-name"
          required
          maxLength={60}
          error={errorText('firstName')}
          {...register('firstName')}
        />
        <TextField
          id={`${id}-last`}
          label={t('lastName')}
          autoComplete="family-name"
          maxLength={60}
          error={errorText('lastName')}
          {...register('lastName')}
        />
      </div>

      <TextField
        id={`${id}-title`}
        label={t('title')}
        hint={t('titleHint')}
        autoComplete="organization-title"
        maxLength={80}
        error={errorText('title')}
        {...register('title')}
      />

      <div className="grid gap-2">
        <Label htmlFor={`${id}-bio`}>{t('bio')}</Label>
        <Textarea
          id={`${id}-bio`}
          maxLength={PROFILE_BIO_MAX}
          aria-invalid={errors.bio ? true : undefined}
          aria-describedby={`${id}-bio-hint`}
          {...register('bio')}
        />
        <p
          id={`${id}-bio-hint`}
          className={
            errors.bio
              ? 'text-destructive type-label-info'
              : 'text-muted-foreground type-label-info'
          }
        >
          {errors.bio ? errorText('bio') : t('bioHint', { max: PROFILE_BIO_MAX })}
        </p>
      </div>

      {profile.isMinor ? (
        <p className="rounded-control border px-3 py-2 type-label-info">{t('minorNote')}</p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id={`${id}-city`}
          label={t('city')}
          autoComplete="address-level2"
          maxLength={80}
          error={errorText('city')}
          {...register('city')}
        />
        <TextField
          id={`${id}-school`}
          label={t('school')}
          maxLength={120}
          error={errorText('school')}
          {...register('school')}
        />
      </div>

      <fieldset className="grid gap-3">
        <legend className="type-label">{t('links.legend')}</legend>
        <p className="text-muted-foreground -mt-1 type-label-info">
          {t('links.hint', { max: PROFILE_LINKS_MAX })}
        </p>
        {links.fields.map((link, index) => (
          <div
            key={link.id}
            className="grid gap-3 border-b pb-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end"
          >
            <TextField
              id={`${id}-link-${index}-label`}
              label={t('links.label', { number: index + 1 })}
              maxLength={40}
              error={errors.links?.[index]?.label ? t('errors.linkLabel') : undefined}
              {...register(`links.${index}.label`)}
            />
            <TextField
              id={`${id}-link-${index}-url`}
              label={t('links.url', { number: index + 1 })}
              type="url"
              inputMode="url"
              placeholder="https://"
              maxLength={300}
              error={errors.links?.[index]?.url ? t('errors.linkUrl') : undefined}
              {...register(`links.${index}.url`)}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('links.remove', { number: index + 1 })}
              onClick={() => links.remove(index)}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>
        ))}
        {links.fields.length < PROFILE_LINKS_MAX ? (
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => links.append({ label: '', url: '' })}
            >
              <PlusIcon aria-hidden="true" />
              {t('links.add')}
            </Button>
          </div>
        ) : null}
      </fieldset>

      <div aria-live="polite" className="empty:hidden">
        {status.kind === 'saved' ? <FormMessage tone="success">{t('saved')}</FormMessage> : null}
        {status.kind === 'error' ? (
          <FormMessage tone="error">{t(`errors.form.${status.error}`)}</FormMessage>
        ) : null}
      </div>
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('saving') : t('save')}
        </Button>
      </div>
    </form>
  );
}
