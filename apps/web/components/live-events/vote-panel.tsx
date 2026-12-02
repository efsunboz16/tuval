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
 * The organiser's view of the vote (ROADMAP 11.4, 11.8; EVENTS.md §3.6): it begins by
 * itself once photos close, each work moves on with its time or once everyone has scored
 * it, and the places come up on the stage by themselves. Here: where it is, and the
 * emergency hand (pause, go on, next work); at the end, sharing the results.
 */
export function VotePanel({ state, offsetMs }: { state: LiveEventState; offsetMs: number }) {
  const t = useTranslations('clubs.liveEventWizard.vote');
  const { busy, failed, run } = useLiveEventAction();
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
  const ticking = state.status === 'voting' || state.status === 'closed';
  const serverNow = useServerNow(offsetMs, ticking);
  const actions = voteActions(state.id);
  const intro =
    state.status === 'closed' ||
    (voting !== null && !voting.done && Date.parse(voting.slideStartedAt) > serverNow);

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

      {intro ? (
        <p data-slot="live-event-vote-intro" className="type-body">
          {t('starting')}
        </p>
      ) : state.status === 'voting' && voting ? (
        voting.done ? (
          <p className="type-body tabular-nums">
            {t('done', {
              seconds: Math.ceil(remainingMs(voting.resultsAt, 0, serverNow) / 1000),
            })}
          </p>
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
            <p data-slot="live-event-votes" aria-live="polite" className="type-body tabular-nums">
              {t('votes', { count: voting.voteCount, voters: voting.voterCount })}
            </p>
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
        <p data-slot="live-event-revealed" className="type-body tabular-nums">
          {t('revealed', { revealed: results.revealed, count: results.placeCount })}
        </p>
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
