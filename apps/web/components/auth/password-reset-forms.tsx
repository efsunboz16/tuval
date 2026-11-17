'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  PASSWORD_MIN_LENGTH,
  requestPasswordResetSchema,
  resetPasswordSchema,
  type RequestPasswordResetInput,
  type ResetPasswordInput,
} from '@tuval/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import {
  authClient,
  authErrorKey,
  PASSWORD_RESET_PATH,
  type AuthErrorKey,
} from '@/lib/auth-client';

import { FormMessage, TextField, useAuthErrorText, useFieldErrorText } from './fields';

export function RequestResetForm() {
  const t = useTranslations('auth');
  const fieldError = useFieldErrorText();
  const authError = useAuthErrorText();
  const [state, setState] = useState<'idle' | 'sent' | AuthErrorKey>('idle');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RequestPasswordResetInput>({
    resolver: zodResolver(requestPasswordResetSchema),
    defaultValues: { email: '' },
  });

  async function onSubmit(values: RequestPasswordResetInput) {
    const { error } = await authClient.requestPasswordReset({
      email: values.email,
      redirectTo: PASSWORD_RESET_PATH,
    });
    // The answer is the same whether or not the address has an account.
    setState(error ? authErrorKey(error) : 'sent');
  }

  if (state === 'sent') return <FormMessage tone="success">{t('reset.sent')}</FormMessage>;

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      className="grid gap-4"
    >
      {state !== 'idle' ? <FormMessage tone="error">{authError(state)}</FormMessage> : null}
      <TextField
        id="email"
        type="email"
        label={t('fields.email')}
        autoComplete="email"
        inputMode="email"
        error={fieldError(errors.email?.message)}
        {...register('email')}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? t('reset.requestSubmitting') : t('reset.requestSubmit')}
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const t = useTranslations('auth');
  const fieldError = useFieldErrorText();
  const authError = useAuthErrorText();
  const [state, setState] = useState<'idle' | 'done' | AuthErrorKey>('idle');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '' },
  });

  async function onSubmit(values: ResetPasswordInput) {
    const { error } = await authClient.resetPassword({ newPassword: values.password, token });
    setState(error ? authErrorKey(error) : 'done');
  }

  if (state === 'done') {
    return (
      <div className="grid gap-4">
        <FormMessage tone="success">{t('reset.done')}</FormMessage>
        <Button asChild>
          <Link href="/giris">{t('signIn.submit')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      className="grid gap-4"
    >
      {state !== 'idle' ? (
        <FormMessage tone="error">
          {authError(state)}{' '}
          {state === 'invalidToken' ? (
            <Link href={PASSWORD_RESET_PATH} className="underline underline-offset-4">
              {t('reset.requestAgain')}
            </Link>
          ) : null}
        </FormMessage>
      ) : null}
      <TextField
        id="password"
        type="password"
        label={t('fields.newPassword')}
        autoComplete="new-password"
        hint={t('fields.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        error={fieldError(errors.password?.message)}
        {...register('password')}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? t('reset.submitting') : t('reset.submit')}
      </Button>
    </form>
  );
}
