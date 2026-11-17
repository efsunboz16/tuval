'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { signInSchema, type SignInInput } from '@tuval/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import {
  AFTER_SIGN_IN_PATH,
  authClient,
  authErrorKey,
  pendingEmail,
  type AuthErrorKey,
} from '@/lib/auth-client';

import { FormMessage, TextField, useAuthErrorText, useFieldErrorText } from './fields';

export function SignInForm({ initialError }: { initialError?: AuthErrorKey }) {
  const t = useTranslations('auth');
  const fieldError = useFieldErrorText();
  const authError = useAuthErrorText();
  const router = useRouter();
  const [serverError, setServerError] = useState<AuthErrorKey | null>(initialError ?? null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  async function onSubmit(values: SignInInput) {
    setServerError(null);
    const { error } = await authClient.signIn.email(values);

    if (error) {
      const key = authErrorKey(error);
      if (key === 'emailNotVerified') pendingEmail.set(values.email);
      setServerError(key);
      return;
    }

    router.push(AFTER_SIGN_IN_PATH);
    router.refresh();
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      className="grid gap-4"
    >
      {serverError ? (
        <FormMessage tone="error">
          {authError(serverError)}{' '}
          {serverError === 'emailNotVerified' ? (
            <Link href="/eposta-dogrula" className="underline underline-offset-4">
              {t('verify.resendLink')}
            </Link>
          ) : null}
        </FormMessage>
      ) : null}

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
        autoComplete="current-password"
        error={fieldError(errors.password?.message)}
        {...register('password')}
      />

      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? t('signIn.submitting') : t('signIn.submit')}
      </Button>

      <p className="text-sm">
        <Link href="/sifre-sifirla" className="underline underline-offset-4">
          {t('signIn.forgot')}
        </Link>
      </p>
    </form>
  );
}
