import { router } from 'expo-router';
import { useEffect } from 'react';

import { screenOf } from '@/lib/app-link';
import { takePendingLink } from '@/lib/pending-link';

/**
 * Opens a link kept from before sign-in (or the welcome step, or an account switch) once
 * the signed-in app is up. Renders nothing.
 */
export function PendingLinkOpener() {
  useEffect(() => {
    let cancelled = false;
    void takePendingLink().then((link) => {
      if (link && !cancelled) router.push(screenOf(link));
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
