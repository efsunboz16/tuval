import { expoClient } from '@better-auth/expo/client';
import { BRAND } from '@tuval/shared';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';

import { apiBaseUrl } from './config';

/**
 * Better Auth on the phone (CLAUDE.md, mobile rules). The session cookie is kept in the
 * secure store and sent with every auth request; the last session is cached there too,
 * so a signed-in app opens signed in, even offline.
 */
export const authClient = createAuthClient({
  baseURL: apiBaseUrl(),
  plugins: [
    expoClient({
      scheme: BRAND.appScheme,
      storagePrefix: BRAND.appScheme,
      storage: SecureStore,
    }),
  ],
});

/** Where the email verification link sends the phone: back to the app's sign-in. */
export const VERIFIED_CALLBACK_PATH = '/giris?dogrulandi=1';
