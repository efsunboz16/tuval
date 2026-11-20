'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { requestPasswordResetSchema, type RequestPasswordResetInput } from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import {
  authClient,
  authErrorKey,
  pendingEmail,
  verifiedCallbackPath,
  type AuthErrorKey,
} from '@/lib/auth-client';

import { FormMessage, TextField, useAuthErrorText, useFieldErrorText } from './fields';

/** Sends a fresh verification link. The address is prefilled when we know it. */
export function ResendVerification({ next }: { next?: string }) {
  const t = useTranslations('auth');
  const fieldError = useFieldErrorText();
  const authError = useAuthErrorText();
  const [state, setState] = useState<'idle' | 'sent' | AuthErrorKey>('idle');

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RequestPasswordResetInput>({
    resolver: zodResolver(requestPasswordResetSchema),
    defaultValues: { email: '' },
  });

  useEffect(() => {
    const remembered = pendingEmail.get();
    if (remembered) setValue('email', remembered);
  }, [setValue]);

  async function onSubmit(values: RequestPasswordResetInput) {
    const { error } = await authClient.sendVerificationEmail({
      email: values.email,
      callbackURL: verifiedCallbackPath(next),
    });
    setState(error ? authErrorKey(error) : 'sent');
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      className="grid gap-4"
    >
      {state === 'sent' ? <FormMessage tone="success">{t('verify.resent')}</FormMessage> : null}
      {state !== 'idle' && state !== 'sent' ? (
        <FormMessage tone="error">{authError(state)}</FormMessage>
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
      <Button type="submit" variant="outline" disabled={isSubmitting}>
        {isSubmitting ? t('verify.resendSubmitting') : t('verify.resendSubmit')}
      </Button>
    </form>
  );
}
