'use client';

import {
  createClubInviteSchema,
  INVITE_DURATIONS,
  INVITE_LABEL_MAX,
  INVITE_MAX_USES_MAX,
  INVITE_ROLES,
} from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { fieldClassName } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * Makes an invite link (ROADMAP 6.3): a label for the club's own records, the role it
 * gives, how long it works and how many may use it. The new link appears at the top of
 * the list below, rendered by the server.
 */

interface Values {
  label: string;
  grantsRole: string;
  duration: string;
  maxUses: string;
}

type Status = { kind: 'idle' | 'created' } | { kind: 'error'; error: 'tooMany' | 'generic' };

export function InviteForm({ slug }: { slug: string }) {
  const t = useTranslations('clubs.invites');
  const tRole = useTranslations('clubs.role');
  const id = useId();
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    defaultValues: { label: '', grantsRole: 'member', duration: '7', maxUses: '' },
  });

  async function onSubmit(values: Values) {
    setStatus({ kind: 'idle' });
    clearErrors();
    const maxUses = values.maxUses.trim();
    const parsed = createClubInviteSchema.safeParse({
      label: values.label,
      grantsRole: values.grantsRole,
      expiresInDays: values.duration === 'none' ? null : Number(values.duration),
      maxUses: maxUses === '' ? null : Number(maxUses),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [field] = issue.path;
        if (field === 'label' || field === 'maxUses') {
          setError(field, { type: 'invalid' }, { shouldFocus: true });
        }
      }
      return;
    }

    const res = await api.clubs[':slug'].invites.$post({ param: { slug }, json: parsed.data });
    if (res.ok) {
      reset();
      setStatus({ kind: 'created' });
      router.refresh();
      return;
    }
    const code: number = res.status;
    setStatus({ kind: 'error', error: code === 429 ? 'tooMany' : 'generic' });
  }

  return (
    <form
      noValidate
      className="grid gap-6"
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
    >
      <TextField
        id={`${id}-label`}
        label={t('form.label')}
        hint={t('form.labelHint')}
        maxLength={INVITE_LABEL_MAX}
        autoComplete="off"
        className="max-w-md"
        error={errors.label ? t('form.errors.label', { max: INVITE_LABEL_MAX }) : undefined}
        {...register('label')}
      />

      <fieldset className="grid gap-2">
        <legend className="mb-2 type-label">{t('form.role')}</legend>
        <div className="grid rounded-control border border-input sm:grid-cols-2">
          {INVITE_ROLES.map((role, index) => (
            <label
              key={role}
              htmlFor={`${id}-role-${role}`}
              className={cn(
                'flex cursor-pointer items-start gap-3 px-4 py-3 has-[:focus-visible]:focus-ring',
                index > 0 && 'border-input max-sm:border-t sm:border-l',
              )}
            >
              <input
                id={`${id}-role-${role}`}
                type="radio"
                value={role}
                aria-describedby={`${id}-role-${role}-hint`}
                className="mt-1 size-4 accent-payne"
                {...register('grantsRole')}
              />
              <span className="grid gap-0.5">
                <span className="type-label">{tRole(role)}</span>
                <span
                  id={`${id}-role-${role}-hint`}
                  className="type-label-info text-muted-foreground"
                >
                  {t(`form.roleHint.${role}`)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-2">
          <Label htmlFor={`${id}-duration`}>{t('form.duration')}</Label>
          <select
            id={`${id}-duration`}
            className={cn(fieldClassName, 'h-10')}
            {...register('duration')}
          >
            {INVITE_DURATIONS.map((days) => (
              <option key={days} value={String(days)}>
                {t(`form.durations.${days}`)}
              </option>
            ))}
            <option value="none">{t('form.durations.none')}</option>
          </select>
        </div>
        <TextField
          id={`${id}-uses`}
          label={t('form.maxUses')}
          hint={t('form.maxUsesHint', { max: INVITE_MAX_USES_MAX })}
          type="number"
          inputMode="numeric"
          min={1}
          max={INVITE_MAX_USES_MAX}
          error={
            errors.maxUses ? t('form.errors.maxUses', { max: INVITE_MAX_USES_MAX }) : undefined
          }
          {...register('maxUses')}
        />
      </div>

      {status.kind === 'error' ? (
        <FormMessage tone="error">{t(`form.errors.${status.error}`)}</FormMessage>
      ) : null}
      {status.kind === 'created' ? (
        <FormMessage tone="success">{t('form.created')}</FormMessage>
      ) : null}

      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('form.submitting') : t('form.submit')}
        </Button>
      </div>
    </form>
  );
}
