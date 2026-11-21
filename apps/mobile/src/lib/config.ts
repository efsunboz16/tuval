import Constants from 'expo-constants';

// Addresses and public ids the app needs. EXPO_PUBLIC_* values come from apps/mobile/.env
// and are written into the bundle, so only public values belong there (.env.example).

/** Host of the computer serving the bundle in development, such as 192.168.1.20. */
function devHost(): string {
  return Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
}

function trimmed(value: string | undefined): string | null {
  const text = value?.trim();
  return text ? text.replace(/\/$/, '') : null;
}

/**
 * Where the API is. EXPO_PUBLIC_API_URL wins. Without it, a development build asks the
 * computer that serves the bundle: its LAN address with the API's port, so a phone on
 * the same Wi-Fi finds it with no setup.
 */
export function apiBaseUrl(): string {
  return trimmed(process.env.EXPO_PUBLIC_API_URL) ?? `http://${devHost()}:4000`;
}

/** The website, for pages the app links to (legal texts, password reset). */
export function webBaseUrl(): string {
  return trimmed(process.env.EXPO_PUBLIC_APP_URL) ?? `http://${devHost()}:3000`;
}

/**
 * Google's web client id. Native sign-in asks Google for an ID token issued to it, which
 * the API accepts (ARCHITECTURE.md §10). Null hides nothing: the button explains it.
 */
export const googleWebClientId: string | null = trimmed(
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
);
