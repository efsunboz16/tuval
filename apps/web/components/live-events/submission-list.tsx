'use client';

import type { LiveEventState } from '@tuval/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useLiveEventAction, voteActions } from '@/lib/live-event-actions';

type Submissions = NonNullable<LiveEventState['manage']>['submissions'];

/**
 * The works as they come in (ROADMAP 11.3, EVENTS.md §4): for the organiser, live from
 * the channel. Each shows the phone's corrected image until the server's digitization is
 * kept; works are never cropped (CLAUDE.md). Until the results, the organiser can take
 * an unsuitable work off the stage (ROADMAP 11.4), after a second click; it is logged.
 */
export function SubmissionList({
  eventId,
  submissions,
  participantCount,
  canHide,
}: {
  eventId: string;
  submissions: Submissions;
  participantCount: number;
  canHide: boolean;
}) {
  const t = useTranslations('clubs.liveEventWizard.submissions');
  const format = useFormatter();
  const { busy, failed, run } = useLiveEventAction();
  const [confirming, setConfirming] = useState<string | null>(null);
  const hide = (id: string) =>
    void run(() => voteActions(eventId).hide(id)).then(() => setConfirming(null));

  return (
    <section
      data-slot="live-event-submissions"
      aria-labelledby="live-event-submissions"
      className="grid gap-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 id="live-event-submissions" className="type-h4">
          {t('title')}
        </h3>
        <span aria-live="polite" className="type-label tabular-nums">
          {t('count', { count: submissions.length, total: participantCount })}
        </span>
      </div>
      {submissions.length === 0 ? (
        <p className="type-body text-muted-foreground">{t('none')}</p>
      ) : (
        <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {submissions.map((work) => (
            <li
              key={work.userId}
              data-hidden={work.hiddenAt ? '' : undefined}
              className="grid content-start gap-2"
            >
              <div className="flex aspect-square items-center justify-center bg-muted p-2 in-data-hidden:opacity-40">
                {work.imageUrl ? (
                  // A short-lived private link, not a processed artwork: a plain image.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={work.imageUrl}
                    alt={t('alt', { name: `${work.firstName} ${work.lastName}`.trim() })}
                    loading="lazy"
                    decoding="async"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : null}
              </div>
              <div className="grid gap-1">
                <p className="type-label">{`${work.firstName} ${work.lastName}`.trim()}</p>
                <p className="flex flex-wrap items-center gap-2 type-label-info text-muted-foreground">
                  <time dateTime={work.submittedAt} className="tabular-nums">
                    {format.dateTime(new Date(work.submittedAt), {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </time>
                  {work.replacedAt ? <Badge variant="outline">{t('replaced')}</Badge> : null}
                </p>
                <p className="type-meta text-muted-foreground">
                  {work.digitized ? t('digitized') : t('phone')}
                </p>
                {work.hiddenAt ? (
                  <Badge variant="strong" className="w-fit">
                    {t('hidden')}
                  </Badge>
                ) : canHide ? (
                  confirming === work.id ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => hide(work.id)}
                      >
                        {t('confirmHide')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirming(null)}
                      >
                        {t('cancelHide')}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-fit"
                      aria-label={t('hideLabel', {
                        name: `${work.firstName} ${work.lastName}`.trim(),
                      })}
                      onClick={() => setConfirming(work.id)}
                    >
                      {t('hide')}
                    </Button>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      {failed ? <FormMessage tone="error">{t('hideFailed')}</FormMessage> : null}
    </section>
  );
}
