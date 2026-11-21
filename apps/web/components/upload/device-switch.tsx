'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

import { isMobileBrowser } from '@/lib/device';

const subscribe = () => () => undefined;

/**
 * Shows `phone` or `computer`. The server renders its guess from the user agent; the
 * browser checks again once hydrated (an iPad passes for a Mac to the server) and swaps
 * only when the guess was wrong.
 */
export function DeviceSwitch({
  serverGuess,
  phone,
  computer,
}: {
  serverGuess: 'phone' | 'computer';
  phone: ReactNode;
  computer: ReactNode;
}) {
  const onPhone = useSyncExternalStore(subscribe, isMobileBrowser, () => serverGuess === 'phone');
  return <>{onPhone ? phone : computer}</>;
}
