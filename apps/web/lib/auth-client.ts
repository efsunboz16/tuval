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

// The mapping is shared with the app (packages/shared); imports keep using this module.
export { AUTH_ERROR_KEYS, authErrorKey, type AuthErrorKey } from '@tuval/shared';
