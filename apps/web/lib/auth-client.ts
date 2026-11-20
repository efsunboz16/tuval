import { createAuthClient } from 'better-auth/react';

import { withNext } from './paths';

// No baseURL: requests go to this origin (/api/auth), which next.config.ts proxies
// to the API, so the session cookie stays first-party.
export const authClient = createAuthClient();

/** Where the email verification link lands after the API has verified the token. */
export const VERIFIED_CALLBACK_PATH = '/eposta-dogrula?durum=tamam';

/** The verification landing, still carrying where the person was going. */
export function verifiedCallbackPath(next?: string): string {
  return withNext(VERIFIED_CALLBACK_PATH, next);
}
export const PASSWORD_RESET_PATH = '/sifre-sifirla';

const PENDING_EMAIL_KEY = 'tuval.pendingEmail';

/** Remembers the address awaiting verification without putting it in the URL. */
export const pendingEmail = {
  get(): string {
    try {
      return window.sessionStorage.getItem(PENDING_EMAIL_KEY) ?? '';
    } catch {
      return '';
    }
  },
  set(email: string): void {
    try {
      window.sessionStorage.setItem(PENDING_EMAIL_KEY, email);
    } catch {
      // Storage can be unavailable (private mode); the page then asks for the address.
    }
  },
};

export const AUTH_ERROR_KEYS = [
  'invalidCredentials',
  'emailNotVerified',
  'emailInUse',
  'consentsRequired',
  'invalidToken',
  'tooManyRequests',
  'generic',
] as const;
export type AuthErrorKey = (typeof AUTH_ERROR_KEYS)[number];

/** Maps an API auth error to a message key. Unknown errors get the generic message. */
export function authErrorKey(
  error: { code?: string | undefined; status?: number } | null,
): AuthErrorKey {
  if (error?.status === 429) return 'tooManyRequests';
  switch (error?.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
    case 'INVALID_EMAIL':
    case 'INVALID_PASSWORD':
      return 'invalidCredentials';
    case 'EMAIL_NOT_VERIFIED':
      return 'emailNotVerified';
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'emailInUse';
    case 'CONSENTS_REQUIRED':
      return 'consentsRequired';
    case 'INVALID_TOKEN':
    case 'TOKEN_EXPIRED':
      return 'invalidToken';
    default:
      return 'generic';
  }
}
