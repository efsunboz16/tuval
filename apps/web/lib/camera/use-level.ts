'use client';

import { levelOf, smoothGravity, type Gravity, type Level } from '@tuval/shared';
import { useEffect, useState } from 'react';

/** Standard gravity: the browser gives acceleration in m/s². */
const G = 9.81;
/** The indicator changes at most this often (the app reads its sensor at 5 Hz). */
const UPDATE_MS = 200;

type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * iOS asks before a page may read the motion sensor, and only from a tap: call this in the
 * click that opens the camera. Elsewhere it does nothing.
 */
export async function askForMotion(): Promise<void> {
  const Motion = (globalThis as { DeviceMotionEvent?: MotionPermission }).DeviceMotionEvent;
  if (typeof Motion?.requestPermission !== 'function') return;
  await Motion.requestPermission().catch(() => undefined);
}

/**
 * The flatness indicator in the browser (ROADMAP 12.2; the app's `use-level`): gravity
 * from `devicemotion`, smoothed, as degrees from parallel to the work. Null on a computer
 * or without the sensor; the indicator is then not shown.
 */
export function useLevel(active: boolean): Level | null {
  const [level, setLevel] = useState<Level | null>(null);

  useEffect(() => {
    if (!active) return;
    let gravity: Gravity | null = null;
    let shown = 0;
    const read = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (a?.x == null || a.y == null || a.z == null) return;
      gravity = smoothGravity(gravity, { x: a.x / G, y: a.y / G, z: a.z / G });
      const now = Date.now();
      if (now - shown < UPDATE_MS) return;
      shown = now;
      const next = levelOf(gravity);
      setLevel((previous) =>
        previous?.degrees === next?.degrees && previous?.mode === next?.mode ? previous : next,
      );
    };
    window.addEventListener('devicemotion', read);
    return () => window.removeEventListener('devicemotion', read);
  }, [active]);

  return level;
}
