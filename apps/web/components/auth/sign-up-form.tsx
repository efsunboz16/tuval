'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { PASSWORD_MIN_LENGTH, signUpSchema, type SignUpInput } from '@tuval/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { withNext } from '@/lib/paths';
import {
  authClient,
  authErrorKey,
  pendingEmail,
  verifiedCallbackPath,
  type AuthErrorKey,
} from '@/lib/auth-client';

import {
  CheckboxField,
  FormMessage,
  TextField,
  useAuthErrorText,
  useFieldErrorText,
} from './fields';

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

/** `next`: where to go once the account is verified and welcomed (e.g. an invite). */
export function SignUpForm({ next }: { next?: string }) {
  const t = useTranslations('auth');
  const fieldError = useFieldErrorText();
  const authError = useAuthErrorText();
  const router = useRouter();
  const [serverError, setServerError] = useState<AuthErrorKey | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      acceptTerms: false,
      acceptPrivacy: false,
      isMinor: false,
      guardianConsent: false,
    },
  });
  const isMinor = useWatch({ control, name: 'isMinor' });

  async function onSubmit(values: SignUpInput) {
    setServerError(null);
    // The consent fields are read by the API's sign-up hook; they are not user columns,
    // so the request goes through $fetch instead of the typed signUp.email().
    const { error } = await authClient.$fetch('/sign-up/email', {
      method: 'POST',
      body: { ...values, callbackURL: verifiedCallbackPath(next) },
    });

    if (error) {
      setServerError(authErrorKey(error));
      return;
    }

    pendingEmail.set(values.email);
    router.push(withNext('/eposta-dogrula', next));
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      className="grid gap-4"
    >
      {serverError ? <FormMessage tone="error">{authError(serverError)}</FormMessage> : null}

      <TextField
        id="name"
        label={t('fields.name')}
        autoComplete="name"
        error={fieldError(errors.name?.message)}
        {...register('name')}
      />
      <TextField
        id="email"
        type="email"
        label={t('fields.email')}
        autoComplete="email"
        inputMode="email"
        error={fieldError(errors.email?.message)}
        {...register('email')}
      />
      <TextField
        id="password"
        type="password"
        label={t('fields.password')}
        autoComplete="new-password"
        hint={t('fields.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        error={fieldError(errors.password?.message)}
        {...register('password')}
      />

      <fieldset className="grid gap-3">
        <legend className="sr-only">{t('signUp.consentsLegend')}</legend>

        <Controller
          control={control}
          name="acceptTerms"
          render={({ field }) => (
            <CheckboxField
              id="acceptTerms"
              checked={field.value}
              onCheckedChange={field.onChange}
              error={fieldError(errors.acceptTerms?.message)}
            >
              {t.rich('signUp.acceptTerms', { link: legalLink('/kullanim-sartlari') })}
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
              error={fieldError(errors.acceptPrivacy?.message)}
            >
              {t.rich('signUp.acceptPrivacy', { link: legalLink('/kvkk') })}
            </CheckboxField>
          )}
        />
        <Controller
          control={control}
          name="isMinor"
          render={({ field }) => (
            <CheckboxField id="isMinor" checked={field.value} onCheckedChange={field.onChange}>
              {t('signUp.isMinor')}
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
                error={fieldError(errors.guardianConsent?.message)}
              >
                {t('signUp.guardianConsent')}
              </CheckboxField>
            )}
          />
        ) : null}
      </fieldset>

      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? t('signUp.submitting') : t('signUp.submit')}
      </Button>
    </form>
  );
}
