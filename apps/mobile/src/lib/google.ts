import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { authErrorKey, type AuthErrorKey } from '@tuval/shared';

import { authClient } from './auth';
import { googleWebClientId } from './config';

export type GoogleSignInResult =
  'ok' | 'cancelled' | 'notConfigured' | 'noPlayServices' | 'failed' | AuthErrorKey;

/** Android's code when the app's package and signing key are not registered with Google. */
const DEVELOPER_ERROR = '10';

let configured = false;

/**
 * Native Google sign-in (ARCHITECTURE.md §10): the phone's account picker returns an ID
 * token issued to the web client id, and Better Auth verifies it and opens a session. No
 * browser redirect is involved, so it works on a development build on the LAN as well.
 */
export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!googleWebClientId) return 'notConfigured';
  if (!configured) {
    GoogleSignin.configure({ webClientId: googleWebClientId });
    configured = true;
  }

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return 'cancelled';
    const token = response.data.idToken;
    if (!token) return 'failed';

    const { error } = await authClient.signIn.social({ provider: 'google', idToken: { token } });
    if (error) {
      const key = authErrorKey(error);
      return key === 'generic' ? 'failed' : key;
    }
    return 'ok';
  } catch (error) {
    if (!isErrorWithCode(error)) return 'failed';
    switch (error.code) {
      case statusCodes.SIGN_IN_CANCELLED:
      case statusCodes.IN_PROGRESS:
        return 'cancelled';
      case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
        return 'noPlayServices';
      case DEVELOPER_ERROR:
        return 'notConfigured';
      default:
        return 'failed';
    }
  }
}

/** Forgets the Google account on the phone, so the next sign-in offers the picker again. */
export async function signOutOfGoogle(): Promise<void> {
  if (!configured) return;
  try {
    await GoogleSignin.signOut();
  } catch {
    // Nothing to forget.
  }
}
