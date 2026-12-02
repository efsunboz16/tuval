'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { errorCodeOf } from '@/lib/api-error';

type JoinError = 'LIVE_EVENT_FULL' | 'LIVE_EVENT_CLOSED' | 'tooMany' | 'generic';

async function joinErrorOf(res: Response): Promise<JoinError> {
  if (res.status === 429) return 'tooMany';
  const code = await errorCodeOf(res);
  return code === 'LIVE_EVENT_FULL' || code === 'LIVE_EVENT_CLOSED' ? code : 'generic';
}

/**
 * Joining a live event and leaving it (ROADMAP 11.1). Joining goes straight to the room on
 * the phone (11.8); leaving renders the page again. The API checks the audience, the
 * capacity and the state.
 */
export function JoinActions({
  eventId,
  joined,
  roomHref,
  canLeave = true,
  over = false,
}: {
  eventId: string;
  joined: boolean;
  /** The participant's room: where joining leads, and the way back to it. */
  roomHref: string;
  /** Leaving is open until the drawing starts. */
  canLeave?: boolean;
  /** The event is finished: no "it is running" any more. */
  over?: boolean;
}) {
  const t = useTranslations('liveEvents.page');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<JoinError | null>(null);

  async function run(action: 'join' | 'leave') {
    setBusy(true);
    setError(null);
    const res = await api['live-events'][':id'][action].$post({ param: { id: eventId } });
    setBusy(false);
    if (res.status !== 200) return setError(await joinErrorOf(res));
    if (action === 'join') router.push(roomHref);
    else router.refresh();
  }

  return (
    <div data-slot="live-event-join" className="grid justify-items-start gap-3">
      {joined ? (
        <>
          <p role="status" className="type-body">
            {canLeave ? t('joined') : over ? t('joinedOver') : t('joinedRunning')}
          </p>
          {over ? null : (
            <Button asChild size="lg">
              <Link href={roomHref}>{t('toRoom')}</Link>
            </Button>
          )}
          {canLeave ? (
            <Button
              type="button"
              variant="ghost"
              className="-ml-3"
              disabled={busy}
              onClick={() => void run('leave')}
            >
              {busy ? t('leaving') : t('leave')}
            </Button>
          ) : null}
        </>
      ) : (
        <Button type="button" size="lg" disabled={busy} onClick={() => void run('join')}>
          {busy ? t('joining') : t('join')}
        </Button>
      )}
      {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
    </div>
  );
}
