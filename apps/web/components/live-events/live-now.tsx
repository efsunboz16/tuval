'use client';

import {
  formatCountdown,
  liveStateDeadline,
  liveStateStatusAt,
  remainingMs,
  type LiveEventStatus,
} from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

import { Badge } from '@/components/ui/badge';
import { useLiveEvent, useServerNow } from '@/lib/live-event-channel';

/**
 * The live parts of an event's page (ROADMAP 11.2): they read the page's channel and fall
 * back to what the server rendered. A new status renders the page again, so joining and
 * its blocks follow.
 */

function useLiveStatus(initial: LiveEventStatus) {
  const channel = useLiveEvent();
  const state = channel?.state ?? null;
  const ticking = state?.status === 'drawing' || state?.status === 'submitting';
  const serverNow = useServerNow(channel?.offsetMs ?? 0, ticking);
  const status = state ? liveStateStatusAt(state, serverNow) : initial;
  return { channel, state, serverNow, status };
}

export function LiveStatusBadge({ initial }: { initial: LiveEventStatus }) {
  const t = useTranslations('liveEvents.status');
  const router = useRouter();
  const { state } = useLiveStatus(initial);
  const stored = state?.status ?? initial;
  const shown = useRef(initial);
  useEffect(() => {
    if (stored === shown.current) return;
    shown.current = stored;
    router.refresh();
  }, [stored, router]);
  return (
    <Badge variant="outline" data-slot="live-event-status" aria-live="polite">
      {t(stored)}
    </Badge>
  );
}

export function LivePlaces({ initial, capacity }: { initial: number; capacity: number }) {
  const t = useTranslations('liveEvents.page');
  const channel = useLiveEvent();
  const count = channel?.state?.participantCount ?? initial;
  return (
    <span className="tabular-nums" data-slot="live-event-places">
      {t('placesValue', { count, capacity })}
    </span>
  );
}

/** While the drawing or the grace runs: the time left, on the server's clock. */
export function LiveCountdown() {
  const t = useTranslations('liveEvents.live');
  const { channel, state, serverNow, status } = useLiveStatus('published');
  const deadline = state ? liveStateDeadline(state, status) : null;
  if (!deadline) return null;
  return (
    <div data-slot="live-event-countdown" className="grid gap-2">
      <p className="type-meta text-muted-foreground">
        {status === 'drawing' ? t('drawingLeft') : t('submitLeft')}
      </p>
      <p
        role="timer"
        className="type-poster text-[clamp(2.5rem,10vw,4rem)] leading-none tabular-nums"
      >
        {formatCountdown(remainingMs(deadline, 0, serverNow))}
      </p>
      {channel?.mode === 'polling' ? (
        <p className="type-label-info text-muted-foreground">{t('reconnecting')}</p>
      ) : null}
    </div>
  );
}
