'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  onboardingInputFrom,
  welcomeFormSchema,
  type Wall,
  type WelcomeFormOutput,
  type WelcomeFormValues,
} from '@tuval/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { CheckboxField, FormMessage, TextField, useFieldErrorText } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { portfolioPath } from '@/lib/paths';

import { AvatarUpload } from './avatar-upload';
import { normalizeUsername, UsernameAvailabilityStatus } from './username-availability';
import { WallPicker } from './wall-picker';

const FIELD_ERROR_KEYS = [
  'USERNAME_INVALID',
  'USERNAME_RESERVED',
  'USERNAME_TAKEN',
  'USERNAME_CHANGE_TOO_SOON',
  'TITLE_TOO_LONG',
] as const;
type WelcomeFieldError = (typeof FIELD_ERROR_KEYS)[number];
type FormError = 'consentsRequired' | 'tooManyRequests' | 'generic';

function isWelcomeFieldError(value: unknown): value is WelcomeFieldError {
  return FIELD_ERROR_KEYS.some((key) => key === value);
}

/** Renders the <link>…</link> part of a consent label as a link to the legal page. */
function legalLink(href: string) {
  return function LegalLink(chunks: ReactNode) {
    return (
      <Link href={href} target="_blank" className="underline underline-offset-4">
        {chunks}
      </Link>
    );
  };
}

interface WelcomeFormProps {
  username: string;
  title: string | null;
  wall: Wall;
  avatarUrl: string | null;
  initials: string;
  /** Google sign-ups have not given the mandatory declarations yet. */
  consentsPending: boolean;
  /** Where the person was going (an invite link); else their new portfolio. */
  next?: string | undefined;
}

export function WelcomeForm(props: WelcomeFormProps) {
  const t = useTranslations('welcome');
  const tSignUp = useTranslations('auth.signUp');
  const consentError = useFieldErrorText();
  const router = useRouter();
  const [formError, setFormError] = useState<FormError | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<WelcomeFormValues, unknown, WelcomeFormOutput>({
    resolver: zodResolver(welcomeFormSchema),
    defaultValues: {
      username: props.username,
      title: props.title ?? '',
      wall: props.wall,
      needsConsents: props.consentsPending,
      acceptTerms: false,
      acceptPrivacy: false,
      isMinor: false,
      guardianConsent: false,
    },
  });
  const username = useWatch({ control, name: 'username' });
  const isMinor = useWatch({ control, name: 'isMinor' });
  const changingUsername = normalizeUsername(username) !== props.username;

  const fieldError = (message: string | undefined) =>
    isWelcomeFieldError(message)
      ? t(`errors.${message}`)
      : message
        ? t('errors.generic')
        : undefined;

  async function onSubmit(values: WelcomeFormOutput) {
    setFormError(null);
    const res = await api.me.onboarding.$post({ json: onboardingInputFrom(values) });

    if (res.ok) {
      const me = await res.json();
      router.push(props.next ?? portfolioPath(me.profile.username));
      return;
    }

    // Read the status as a plain number: the typed client only knows the documented ones.
    const status: number = res.status;
    if (status === 429) {
      setFormError('tooManyRequests');
      return;
    }
    const code = await res
      .json()
      .then((body) => ('error' in body ? body.error.code : null))
      .catch(() => null);
    if (code === 'USERNAME_TAKEN' || code === 'USERNAME_CHANGE_TOO_SOON') {
      setError('username', { message: code }, { shouldFocus: true });
    } else if (code === 'CONSENTS_REQUIRED') {
      setFormError('consentsRequired');
    } else {
      setFormError('generic');
    }
  }

  return (
    <div className="grid gap-8">
      <AvatarUpload initialUrl={props.avatarUrl} initials={props.initials} />

      <form
        noValidate
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        className="grid gap-6"
      >
        {formError ? <FormMessage tone="error">{t(`errors.${formError}`)}</FormMessage> : null}

        <div className="grid gap-2">
          <TextField
            id="username"
            label={t('username.label')}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            hint={t('username.hint', { username: normalizeUsername(username) || '…' })}
            error={fieldError(errors.username?.message)}
            {...register('username')}
          />
          {errors.username ? null : (
            <UsernameAvailabilityStatus
              value={username}
              onUseSuggestion={(suggestion) =>
                setValue('username', suggestion, { shouldValidate: true })
              }
            />
          )}
          {changingUsername ? (
            <p className="text-muted-foreground type-label-info">{t('username.changeNote')}</p>
          ) : null}
        </div>

        <TextField
          id="title"
          label={t('titleField.label')}
          hint={t('titleField.hint')}
          autoComplete="organization-title"
          error={fieldError(errors.title?.message)}
          {...register('title')}
        />

        <WallPicker field={register('wall')} />

        {props.consentsPending ? (
          <fieldset className="grid gap-3">
            <legend className="type-label">{t('consents.legend')}</legend>
            <p className="text-muted-foreground -mt-1 type-label-info">{t('consents.intro')}</p>
            <Controller
              control={control}
              name="acceptTerms"
              render={({ field }) => (
                <CheckboxField
                  id="acceptTerms"
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  error={consentError(errors.acceptTerms?.message)}
                >
                  {tSignUp.rich('acceptTerms', { link: legalLink('/kullanim-sartlari') })}
                </CheckboxField>
              )}
            />
            <Controller
              control={control}
              name="acceptPrivacy"
              render={({ field }) => (
                <CheckboxField
                  id="acceptPrivacy"
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  error={consentError(errors.acceptPrivacy?.message)}
                >
                  {tSignUp.rich('acceptPrivacy', { link: legalLink('/kvkk') })}
                </CheckboxField>
              )}
            />
            <Controller
              control={control}
              name="isMinor"
              render={({ field }) => (
                <CheckboxField id="isMinor" checked={field.value} onCheckedChange={field.onChange}>
                  {tSignUp('isMinor')}
                </CheckboxField>
              )}
            />
            {isMinor ? (
              <Controller
                control={control}
                name="guardianConsent"
                render={({ field }) => (
                  <CheckboxField
                    id="guardianConsent"
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    error={consentError(errors.guardianConsent?.message)}
                  >
                    {tSignUp('guardianConsent')}
                  </CheckboxField>
                )}
              />
            ) : null}
          </fieldset>
        ) : null}

        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('submitting') : t('submit')}
        </Button>
      </form>
    </div>
  );
}
