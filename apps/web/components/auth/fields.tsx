'use client';

import type { AuthFieldError } from '@tuval/shared';
import { useTranslations } from 'next-intl';
import type { ComponentProps, ReactNode } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { AuthErrorKey } from '@/lib/auth-client';

/** Translates a schema error key; unknown keys fall back to "required". */
export function useFieldErrorText() {
  const t = useTranslations('auth.errors.field');
  const text: Record<AuthFieldError, string> = {
    required: t('required'),
    invalidEmail: t('invalidEmail'),
    passwordTooShort: t('passwordTooShort'),
    passwordTooLong: t('passwordTooLong'),
    nameTooShort: t('nameTooShort'),
    nameTooLong: t('nameTooLong'),
    mustAccept: t('mustAccept'),
    guardianRequired: t('guardianRequired'),
  };
  return (key: string | undefined) =>
    key === undefined ? undefined : (text[key as AuthFieldError] ?? text.required);
}

export function useAuthErrorText() {
  const t = useTranslations('auth.errors.server');
  const text: Record<AuthErrorKey, string> = {
    invalidCredentials: t('invalidCredentials'),
    emailNotVerified: t('emailNotVerified'),
    emailInUse: t('emailInUse'),
    consentsRequired: t('consentsRequired'),
    invalidToken: t('invalidToken'),
    tooManyRequests: t('tooManyRequests'),
    generic: t('generic'),
  };
  return (key: AuthErrorKey) => text[key];
}

interface TextFieldProps extends ComponentProps<typeof Input> {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
}

export function TextField({ id, label, error, hint, ...input }: TextFieldProps) {
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...input}
      />
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-sm">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface CheckboxFieldProps {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  error?: string | undefined;
  children: ReactNode;
}

export function CheckboxField({
  id,
  checked,
  onCheckedChange,
  error,
  children,
}: CheckboxFieldProps) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-start gap-3">
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={(value) => onCheckedChange(value === true)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5"
        />
        <Label htmlFor={id} className="text-sm leading-snug font-normal">
          <span>{children}</span>
        </Label>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-destructive pl-7 text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Form-level message. Errors are announced immediately; notices politely. */
export function FormMessage({
  tone,
  children,
}: {
  tone: 'error' | 'success';
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={
        tone === 'error'
          ? 'border-destructive/40 text-destructive rounded-md border px-3 py-2 text-sm'
          : 'rounded-md border px-3 py-2 text-sm'
      }
    >
      {children}
    </div>
  );
}
