import { levelOf, smoothGravity, type Gravity, type Level } from '@tuval/shared';
import { Accelerometer } from 'expo-sensors';
import { useEffect, useRef, useState } from 'react';

/**
 * Five readings a second, smoothed: the indicator follows the hand without trembling.
 * Faster needs Android's HIGH_SAMPLING_RATE_SENSORS permission (Android 12+).
 */
const READ_EVERY_MS = 200;

const sameLevel = (a: Level | null, b: Level | null) =>
  a === b || (a !== null && b !== null && a.mode === b.mode && a.degrees === b.degrees);

/**
 * The phone's tilt from parallel to the work, while `active` (DIGITIZATION.md §3.2); null
 * without an accelerometer, or while the phone is shaken.
 */
export function useLevel(active: boolean): Level | null {
  const [level, setLevel] = useState<Level | null>(null);
  const gravity = useRef<Gravity | null>(null);

  useEffect(() => {
    if (!active) return;
    let subscription: { remove: () => void } | null = null;
    let cancelled = false;
    void Accelerometer.isAvailableAsync()
      .then((available) => {
        if (!available || cancelled) return;
        Accelerometer.setUpdateInterval(READ_EVERY_MS);
        subscription = Accelerometer.addListener((reading) => {
          gravity.current = smoothGravity(gravity.current, reading);
          const next = levelOf(gravity.current);
          setLevel((previous) => (sameLevel(previous, next) ? previous : next));
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      subscription?.remove();
      gravity.current = null;
    };
  }, [active]);

  return level;
}
