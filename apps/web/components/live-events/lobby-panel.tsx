'use client';

import type { ManagedLiveEvent } from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { qrDataUrl, spacedCode as spaced } from '@/lib/qr';
import { useLiveEventChannel } from '@/lib/live-event-channel';
import { LIVE_EVENT_CODE_PATH, liveEventPath, liveEventStagePath } from '@/lib/live-event-paths';

import { RunPanel } from './run-panel';
import { SubmissionList } from './submission-list';
import { VotePanel } from './vote-panel';

/** Past the photos: the vote panel runs the event from here. */
const AFTER_DRAWING = ['voting', 'results', 'finished'];

/** Works can be taken off the stage from the drawing until the results. */
const HIDEABLE = ['drawing', 'submitting', 'closed', 'voting'];

/**
 * The lobby (ROADMAP 11.1, 11.2, EVENTS.md §3): opening it gives the six-digit code; the
 * QR code opens the event's page on a phone. Who joined is listed earliest first, kept up
 * to date by the live channel, and the drawing is run from here.
 */
export function LobbyPanel({
  event,
  onChange,
}: {
  event: ManagedLiveEvent;
  onChange: (event: ManagedLiveEvent) => void;
}) {
  const t = useTranslations('clubs.liveEventWizard.lobby');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The QR code and the host it points at; known only in the browser. */
  const [qr, setQr] = useState<{ url: string; host: string } | null>(null);
  const origin = qr?.host ?? '';

  // Once out, the channel keeps the status, the code and the names current.
  const live = useLiveEventChannel(event.status === 'draft' ? null : event.id);
  const status = live.state?.status ?? event.status;
  const joinCode = live.state ? (live.state.manage?.joinCode ?? null) : event.joinCode;
  const participants = live.state?.manage?.participants ?? event.participants;
  const participantCount = live.state?.participantCount ?? event.participantCount;

  // The wizard follows a new status (fields lock once it runs).
  const synced = useRef(event.status);
  useEffect(() => {
    if (!live.state || live.state.status === synced.current) return;
    synced.current = live.state.status;
    void api['live-events'][':id'].manage
      .$get({ param: { id: event.id } })
      .then(async (res) => {
        if (res.status === 200) onChange(await res.json());
      })
      .catch(() => {});
  }, [live.state, event.id, onChange]);

  const open = status === 'lobby' && joinCode !== null;
  useEffect(() => {
    if (!open) return;
    const { origin: base, host } = window.location;
    let live = true;
    void qrDataUrl(`${base}${liveEventPath(event.slug)}`).then((url) => {
      if (live) setQr({ url, host });
    });
    return () => {
      live = false;
    };
  }, [open, event.slug]);

  async function run(request: () => Promise<Response>) {
    setBusy(true);
    setFailed(false);
    const res = await request();
    setBusy(false);
    if (res.status !== 200) return setFailed(true);
    onChange((await res.json()) as ManagedLiveEvent);
  }

  const openLobby = () =>
    run(() => api['live-events'][':id']['open-lobby'].$post({ param: { id: event.id } }));

  // Once the drawing starts, the lobby has done its work: the run and the names remain.
  const lobbyShown = status === 'draft' || status === 'published' || status === 'lobby';

  return (
    <section data-slot="live-event-lobby" aria-labelledby="live-event-lobby" className="grid gap-6">
      <div className={lobbyShown ? 'grid gap-1' : 'sr-only'}>
        <h2 id="live-event-lobby" className="type-h3">
          {t('title')}
        </h2>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>

      {!lobbyShown ? null : status === 'draft' ? (
        <p className="type-body text-muted-foreground">{t('notYet')}</p>
      ) : status === 'published' ? (
        <Button type="button" className="w-fit" disabled={busy} onClick={() => void openLobby()}>
          {busy ? t('opening') : t('open')}
        </Button>
      ) : open ? (
        <div className="grid gap-6 border border-cetvel p-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
          <div className="size-48 justify-self-center bg-white sm:size-56">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element -- a data URL made here
              <img src={qr.url} alt={t('qrAlt')} className="size-full" />
            ) : null}
          </div>
          <div className="grid gap-3">
            <p className="type-meta text-muted-foreground">{t('code')}</p>
            <p
              data-slot="live-event-code"
              className="type-poster text-[clamp(2.5rem,7vw,5.5rem)] leading-none whitespace-nowrap tabular-nums"
              aria-label={joinCode ?? undefined}
            >
              {joinCode ? spaced(joinCode) : null}
            </p>
            <p className="type-label-info text-muted-foreground">
              {t('scan', { address: `${origin}${LIVE_EVENT_CODE_PATH}` })}
            </p>
          </div>
        </div>
      ) : (
        <p className="type-body text-muted-foreground">{t('closed')}</p>
      )}

      {status !== 'draft' && status !== 'cancelled' ? (
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 type-body">
          <a
            href={liveEventStagePath(event.slug)}
            target="_blank"
            rel="noopener"
            className="type-label underline underline-offset-4"
          >
            {t('stage')}
          </a>
          <span className="type-label-info text-muted-foreground">{t('stageHint')}</span>
        </p>
      ) : null}

      {live.state &&
      status !== 'published' &&
      status !== 'cancelled' &&
      !AFTER_DRAWING.includes(status) ? (
        <div className={lobbyShown ? 'border-t border-cetvel pt-6' : undefined}>
          <RunPanel state={live.state} offsetMs={live.offsetMs} />
        </div>
      ) : null}

      {live.state &&
      (status === 'closed' ||
        status === 'voting' ||
        status === 'results' ||
        status === 'finished') ? (
        <div className="border-t border-cetvel pt-6">
          <VotePanel state={live.state} offsetMs={live.offsetMs} />
        </div>
      ) : null}

      {live.state?.manage && live.state.drawingStartedAt ? (
        <div className="border-t border-cetvel pt-6">
          <SubmissionList
            eventId={event.id}
            submissions={live.state.manage.submissions}
            participantCount={live.state.participantCount}
            canHide={HIDEABLE.includes(status)}
          />
        </div>
      ) : null}

      {status !== 'draft' ? (
        <div className="grid gap-3 border-t border-cetvel pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="type-h4">{t('participants')}</h3>
            <span aria-live="polite" className="type-label tabular-nums">
              {t('participantsCount', { count: participantCount, capacity: event.capacity })}
            </span>
          </div>
          {live.mode === 'polling' ? (
            <p className="type-label-info text-muted-foreground">{t('reconnecting')}</p>
          ) : null}
          {participants.length === 0 ? (
            <p className="type-body text-muted-foreground">{t('noParticipants')}</p>
          ) : (
            <ol
              data-slot="live-event-participants"
              className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3"
            >
              {participants.map((person) => (
                <li
                  key={person.userId}
                  className="flex items-baseline gap-2 border-b border-cetvel py-2 type-body"
                >
                  {`${person.firstName} ${person.lastName}`.trim()}
                  <span className="type-label-info text-muted-foreground">@{person.username}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
      {failed ? <FormMessage tone="error">{t('failed')}</FormMessage> : null}
    </section>
  );
}
