import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AppLink } from './app-link';

// A link opened before the app could act on it (signed out, welcome step pending, or
// switching accounts): it is kept here and opened once the person is in the app.

const STORAGE_KEY = 'tuval_pending_link';
/** Long enough to sign up and verify an email; a QR code itself lasts 10 minutes. */
const KEEP_MS = 30 * 60_000;

interface Stored {
  link: AppLink;
  savedAt: number;
}

export async function savePendingLink(link: AppLink): Promise<void> {
  const stored: Stored = { link, savedAt: Date.now() };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stored)).catch(() => undefined);
}

/** The kept link, if it is recent; it is removed either way. */
export async function takePendingLink(): Promise<AppLink | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(STORAGE_KEY);
    const stored = JSON.parse(raw) as Stored;
    return Date.now() - stored.savedAt < KEEP_MS ? stored.link : null;
  } catch {
    return null;
  }
}
