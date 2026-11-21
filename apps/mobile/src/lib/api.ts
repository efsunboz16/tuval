import type { AppType } from '@tuval/api';
import Constants from 'expo-constants';
import { hc } from 'hono/client';

/**
 * Where the API is. EXPO_PUBLIC_API_URL wins (set it in apps/mobile/.env). Without it, a
 * development build asks the computer that serves the bundle: the dev server's LAN
 * address (`hostUri`, such as 192.168.1.20:8081) with the API's port, so a phone on the
 * same Wi-Fi finds it with no setup.
 */
export function apiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:4000`;
}

/**
 * Typed API client (CLAUDE.md, mobile rules): paths, inputs and responses come from the
 * API's route types, the same client the web uses.
 */
export const api = hc<AppType>(apiBaseUrl()).api.v1;
