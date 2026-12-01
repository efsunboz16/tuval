'use client';

import {
  formatCountdown,
  liveEventSharedSchema,
  remainingMs,
  type LiveEventState,
} from '@tuval/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { useServerNow } from '@/lib/live-event-channel';
import { useLiveEventAction, voteActions } from '@/lib/live-event-actions';
import { postPath } from '@/lib/paths';

/**
 * The organiser's controls for the vote (ROADMAP 11.4, EVENTS.md §3.6): start it once
 * photos are closed, then pause, go on, or bring up the next work. The stage shows the
 * same slide; so does every phone.
 */
export function VotePanel({ state, offsetMs }: { state: LiveEventState; offsetMs: number }) {
  const t = useTranslations('clubs.liveEventWizard.vote');
  const { busy, failed, run } = useLiveEventAction();
  const [confirming, setConfirming] = useState(false);
  const [shared, setShared] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const results = state.results;

  async function share() {
    setSharing(true);
    setShareFailed(false);
    try {
      const res = await voteActions(state.id).share();
      const parsed = liveEventSharedSchema.safeParse(res.status === 200 ? await res.json() : null);
      if (parsed.success) setShared(parsed.data.postSlug);
      else setShareFailed(true);
    } catch {
      setShareFailed(true);
    }
    setSharing(false);
  }
  const voting = state.voting;
  const ticking = voting !== null && !voting.done && !state.paused;
  const serverNow = useServerNow(offsetMs, ticking);
  const actions = voteActions(state.id);
  const showable = state.manage?.submissions.filter((work) => work.hiddenAt === null).length ?? 0;

  const left = voting
    ? state.paused
      ? voting.remainingMs
      : remainingMs(voting.slideEndsAt, 0, serverNow)
    : 0;

  return (
    <section data-slot="live-event-vote" aria-labelledby="live-event-vote" className="grid gap-6">
      <div className="grid gap-1">
        <h2 id="live-event-vote" className="type-h3">
          {t('title')}
        </h2>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>

      {state.status === 'closed' ? (
        showable === 0 ? (
          <p className="type-body text-muted-foreground">{t('nothing')}</p>
        ) : confirming ? (
          <div className="grid justify-items-start gap-3 border border-cetvel p-6">
            <p className="type-body">{t('confirmStart', { count: showable })}</p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                disabled={busy}
                onClick={() => void run(actions.start).then(() => setConfirming(false))}
              >
                {t('confirm')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" size="lg" className="w-fit" onClick={() => setConfirming(true)}>
            {t('start')}
          </Button>
        )
      ) : null}

      {state.status === 'voting' && voting ? (
        voting.done ? (
          <div className="grid justify-items-start gap-3">
            <p className="type-body">{t('done')}</p>
            <Button
              type="button"
              size="lg"
              disabled={busy}
              onClick={() => void run(actions.openResults)}
            >
              {t('openResults')}
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 border border-cetvel p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <p data-slot="live-event-slide" className="type-h4 tabular-nums">
                {t('slide', { index: voting.slideIndex + 1, count: voting.slideCount })}
              </p>
              <p role="timer" className="type-label tabular-nums">
                {state.paused ? t('paused') : formatCountdown(left)}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              {state.paused ? (
                <Button type="button" disabled={busy} onClick={() => void run(actions.resume)}>
                  {t('resume')}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run(actions.pause)}
                >
                  {t('pause')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void run(() => actions.skip(voting.slideIndex))}
              >
                {t('next')}
              </Button>
            </div>
          </div>
        )
      ) : null}
      {state.status === 'results' && results ? (
        <div className="grid justify-items-start gap-3 border border-cetvel p-6">
          <p data-slot="live-event-revealed" className="type-body tabular-nums">
            {t('revealed', { revealed: results.revealed, count: results.placeCount })}
          </p>
          <Button
            type="button"
            size="lg"
            disabled={busy}
            onClick={() => void run(() => actions.reveal(results.revealed))}
          >
            {t('reveal', { place: results.placeCount - results.revealed })}
          </Button>
        </div>
      ) : null}

      {state.status === 'finished' ? (
        <div className="grid justify-items-start gap-3">
          <p className="type-body">{t('finished')}</p>
          {shared ? (
            <p className="type-body">
              {t('shared')}{' '}
              <Link href={postPath(shared)} className="underline underline-offset-4">
                {t('sharedLink')}
              </Link>
            </p>
          ) : (
            <Button type="button" variant="outline" disabled={sharing} onClick={() => void share()}>
              {t('share')}
            </Button>
          )}
          {shareFailed ? <FormMessage tone="error">{t('failed')}</FormMessage> : null}
        </div>
      ) : null}
      {failed ? <FormMessage tone="error">{t('failed')}</FormMessage> : null}
    </section>
  );
}
