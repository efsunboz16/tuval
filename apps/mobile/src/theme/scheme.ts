import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import {
  Appearance,
  StyleSheet,
  useColorScheme,
  type ImageStyle,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { palettes, type Palette, type Scheme } from './palette';

/** What the person picked in Ayarlar → Görünüm. */
export type SchemePreference = 'system' | Scheme;
export const SCHEME_PREFERENCES: readonly SchemePreference[] = ['system', 'light', 'dark'];

const STORAGE_KEY = 'tuval_scheme';

function isPreference(value: unknown): value is SchemePreference {
  return SCHEME_PREFERENCES.includes(value as SchemePreference);
}

function apply(preference: SchemePreference) {
  // React Native's own override: useColorScheme() and native views follow it.
  Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference);
}

/** Reads the stored choice and applies it; called once while the splash is up. */
export async function restoreSchemePreference(): Promise<void> {
  const stored = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
  if (isPreference(stored) && stored !== 'system') apply(stored);
}

export async function setSchemePreference(preference: SchemePreference): Promise<void> {
  apply(preference);
  await AsyncStorage.setItem(STORAGE_KEY, preference).catch(() => undefined);
}

/** The stored choice, for the settings screen. */
export function useSchemePreference(): SchemePreference | null {
  const [value, setValue] = useState<SchemePreference | null>(null);
  useEffect(() => {
    let alive = true;
    void AsyncStorage.getItem(STORAGE_KEY)
      .catch(() => null)
      .then((stored) => {
        if (alive) setValue(isPreference(stored) ? stored : 'system');
      });
    return () => {
      alive = false;
    };
  }, []);
  return value;
}

export function useScheme(): Scheme {
  return useColorScheme() === 'dark' ? 'dark' : 'light';
}

/** The colours of the scheme in use. */
export function useColors(): Palette {
  return palettes[useScheme()];
}

type NamedStyles<T> = { [K in keyof T]: ViewStyle | TextStyle | ImageStyle };

/**
 * Styles that depend on the scheme. The factory runs once per scheme and the result is
 * kept, so a component pays only a lookup per render.
 */
export function makeStyles<T extends NamedStyles<T>>(
  factory: (c: Palette) => T & NamedStyles<T>,
): () => Readonly<T> {
  const cache: Partial<Record<Scheme, Readonly<T>>> = {};
  return function useStyles() {
    const scheme = useScheme();
    return (cache[scheme] ??= StyleSheet.create(factory(palettes[scheme])));
  };
}
