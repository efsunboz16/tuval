// Pushes on this phone (ROADMAP 8.8). The person turns them on in the notification
// settings; the app then asks Android for permission, gets the device's Expo push token
// and gives it to the API, which sends every in-app notification there too. Turning them
// off, or signing out, takes the token back off, so the next account on the phone does
// not get the last one's pushes.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { t } from '@/i18n';
import { api } from '@/lib/api';

const STORAGE_KEY = 'tuval_push';

interface Stored {
  /** null: never asked on this phone (or asked before the last sign-out). */
  enabled: boolean | null;
  /** The token last given to the API, to take back off. */
  token: string | null;
}

async function readStored(): Promise<Stored> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Stored;
  } catch {
    // Unreadable: as if never set.
  }
  return { enabled: null, token: null };
}

async function writeStored(stored: Stored): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stored)).catch(() => undefined);
}

export type PushState =
  /** Pushes come to this phone. */
  | 'on'
  | 'off'
  /** Never chosen on this phone: the list offers to turn them on. */
  | 'unset'
  /** Turned on, but Android's permission is off: only the phone's settings can fix it. */
  | 'denied';

export async function pushState(): Promise<PushState> {
  const stored = await readStored();
  if (stored.enabled === null) return 'unset';
  if (!stored.enabled) return 'off';
  const permission = await Notifications.getPermissionsAsync();
  return permission.granted ? 'on' : 'denied';
}

/** Android shows pushes in a channel the person can tune in the phone's settings. */
async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: t('notifications.push.channel'),
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** Throws when the phone cannot have one (no Play services, no Firebase config). */
async function deviceToken(): Promise<string> {
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)
    ?.eas?.projectId;
  const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : {});
  return data;
}

async function register(token: string): Promise<boolean> {
  try {
    const res = await api.me['push-tokens'].$put({
      json: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function unregister(token: string): Promise<boolean> {
  try {
    const res = await api.me['push-tokens'].$delete({ json: { token } });
    return res.ok;
  } catch {
    return false;
  }
}

export type TurnOnResult = 'on' | 'denied' | 'unavailable' | 'failed';

/** Asks for permission (Android shows its prompt once) and registers this phone. */
export async function turnPushOn(): Promise<TurnOnResult> {
  await ensureChannel();
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) {
    await writeStored({ ...(await readStored()), enabled: true });
    return 'denied';
  }
  let token: string;
  try {
    token = await deviceToken();
  } catch {
    return 'unavailable';
  }
  if (!(await register(token))) return 'failed';
  await writeStored({ enabled: true, token });
  return 'on';
}

/** Takes this phone off; false when the API could not be told (nothing changes then). */
export async function turnPushOff(): Promise<boolean> {
  const stored = await readStored();
  if (stored.token && !(await unregister(stored.token))) return false;
  await writeStored({ enabled: false, token: null });
  return true;
}

/**
 * When the app opens: with pushes on, gives the API the phone's token again (it may have
 * changed, and the API keeps track of when each device was last seen); with Android's
 * permission withdrawn meanwhile, takes the token off.
 */
export async function syncPush(): Promise<void> {
  const stored = await readStored();
  if (!stored.enabled) return;
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) {
    if (stored.token && (await unregister(stored.token))) {
      await writeStored({ enabled: true, token: null });
    }
    return;
  }
  try {
    await ensureChannel();
    const token = await deviceToken();
    if (!(await register(token))) return;
    if (stored.token && stored.token !== token) await unregister(stored.token);
    await writeStored({ enabled: true, token });
  } catch {
    // No token on this phone: the settings screen says so when it is opened.
  }
}

/** Before signing out (while the session still works): the phone stops getting pushes. */
export async function forgetPushDevice(): Promise<void> {
  const stored = await readStored();
  if (stored.token) await unregister(stored.token);
  await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}
