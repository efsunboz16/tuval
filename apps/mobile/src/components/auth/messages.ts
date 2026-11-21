import { AUTH_FIELD_ERRORS, type AuthErrorKey, type AuthFieldError } from '@tuval/shared';

import { t } from '@/i18n';

function isFieldError(value: string): value is AuthFieldError {
  return AUTH_FIELD_ERRORS.some((key) => key === value);
}

/** A form schema's error key as text; anything unexpected reads as "fill this in". */
export function fieldErrorText(message: string | undefined): string | undefined {
  if (!message) return undefined;
  return t(`auth.errors.field.${isFieldError(message) ? message : 'required'}`);
}

export function authErrorText(key: AuthErrorKey): string {
  return t(`auth.errors.server.${key}`);
}
