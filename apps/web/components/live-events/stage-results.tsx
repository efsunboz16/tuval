'use client';

import type { LiveEventPlacing, LiveEventState } from '@tuval/shared';
import { useFormatter, useTranslations } from 'next-intl';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { initialsOf } from '@/lib/initials';
import { cn } from '@/lib/utils';

const nameOf = (placing: Pick<LiveEventPlacing, 'firstName' | 'lastName'>) =>
  `${placing.firstName} ${placing.lastName}`.trim();

/** "4,2 ortalama · 17 oy", or that nobody scored it. */
function useScoreLine() {
  const t = useTranslations('liveEvents.stage.results');
  const format = useFormatter();
  return (placing: Pick<LiveEventPlacing, 'average' | 'voteCount'>) =>
    placing.average === null
      ? t('noVotes')
      : t('score', {
          average: format.number(placing.average, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          }),
          votes: placing.voteCount,
        });
}

/** The podium's order, left to right: the first in the middle, the fifth at the end. */
const PODIUM_ORDER = [4, 2, 1, 3, 5];
/** How high each place stands. */
const PEDESTAL: Record<number, string> = {
  1: 'h-[20vh] bg-kadmiyum text-payne',
  2: 'h-[15vh] bg-titanyum/85 text-payne',
  3: 'h-[11vh] bg-okr text-titanyum',
  4: 'h-[7vh] bg-muted',
  5: 'h-[5vh] bg-muted',
};

/**
 * The results on the stage (ROADMAP 11.5, 11.8; EVENTS.md §3.7): the first five, brought
 * out by the clock one at a time from the fifth up. The place just out takes the stage:
 * the work large and uncropped, the person's photo and name, the score; those before it
 * wait in a row below. Then the podium: all five on their steps, the first in the middle
 * and highest, each with their photo, name, work and score. Each reveal hangs the work
 * (`data-reveal`, DESIGN.md §7.2-9); with reduced motion it simply appears.
 */
export function StageResults({ state }: { state: LiveEventState }) {
  const t = useTranslations('liveEvents.stage.results');
  const scoreLine = useScoreLine();
  const results = state.results;
  if (!results) return null;

  if (results.placeCount === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-[3vw]">
        <p className="type-display text-center">{t('none')}</p>
      </div>
    );
  }

  if (results.revealed === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[3vh] px-[3vw] text-center">
        <p className="type-display">{t('title')}</p>
        <p className="type-h3 text-muted-foreground">{t('intro', { count: results.placeCount })}</p>
      </div>
    );
  }

  if (state.status === 'finished') {
    const byRank = new Map(results.placings.map((placing) => [placing.rank, placing]));
    const standing = PODIUM_ORDER.map((rank) => byRank.get(rank)).filter(
      (placing): placing is LiveEventPlacing => placing !== undefined,
    );
    return (
      <ol
        data-slot="live-event-podium"
        aria-label={t('podium')}
        className="flex min-h-0 flex-1 items-end justify-center gap-[2vw] px-[3vw] pt-[2vh]"
      >
        {standing.map((placing) => (
          <li
            key={placing.submissionId}
            data-rank={placing.rank}
            data-reveal={placing.rank === 1 ? 'podium-first' : 'podium'}
            className="flex h-full max-w-[19vw] min-w-0 flex-1 flex-col justify-end"
          >
            <div className="flex min-h-0 flex-1 flex-col items-center justify-end gap-[1.2vh] pb-[1.5vh]">
              <Work placing={placing} hang={false} />
              <Person placing={placing} size={placing.rank === 1 ? 'large' : 'medium'} />
              <div className="grid justify-items-center gap-[0.4vh] text-center">
                <p className={cn(placing.rank === 1 ? 'type-h2' : 'type-h4', 'leading-tight')}>
                  {nameOf(placing)}
                </p>
                <p className="type-label-info text-muted-foreground tabular-nums">
                  {scoreLine(placing)}
                </p>
              </div>
            </div>
            <div
              className={cn(
                'flex items-start justify-center pt-[1vh] type-poster text-[min(5vw,7vh)] leading-none tabular-nums',
                PEDESTAL[placing.rank],
              )}
            >
              {t('place', { rank: placing.rank })}
            </div>
          </li>
        ))}
      </ol>
    );
  }

  const [latest, ...earlier] = results.placings;
  if (!latest) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[2vh] px-[3vw] py-[2vh]">
      <Spotlight
        key={latest.submissionId}
        placing={latest}
        line={scoreLine(latest)}
        large={latest.rank === 1}
      />
      {earlier.length > 0 ? (
        <ol className="flex shrink-0 flex-wrap gap-x-[3vw] gap-y-[1vh] border-t border-cetvel pt-[1.5vh]">
          {earlier.map((placing) => (
            <li key={placing.submissionId} className="flex items-center gap-3">
              <span className="type-h3 tabular-nums">{t('place', { rank: placing.rank })}</span>
              <Person placing={placing} size="small" />
              <span className="type-body">{nameOf(placing)}</span>
              <span className="type-label-info text-muted-foreground tabular-nums">
                {scoreLine(placing)}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/** A place in full: the work on its passe-partout, and beside it the place and the person. */
function Spotlight({
  placing,
  line,
  large,
}: {
  placing: LiveEventPlacing;
  line: string;
  large: boolean;
}) {
  const t = useTranslations('liveEvents.stage.results');
  return (
    <div
      data-slot="live-event-place"
      data-rank={placing.rank}
      className="grid min-h-0 flex-1 items-center gap-[3vw] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
    >
      <Work placing={placing} />
      <div data-reveal="label" className="grid content-center justify-items-start gap-[2vh]">
        <p
          className={`type-poster leading-none tabular-nums ${large ? 'text-[min(22vw,30vh)] text-kadmiyum' : 'text-[min(16vw,22vh)]'}`}
        >
          {t('place', { rank: placing.rank })}
        </p>
        <Person placing={placing} size="large" />
        <p className="type-h1">{nameOf(placing)}</p>
        <p className="type-h3 text-muted-foreground tabular-nums">{line}</p>
      </div>
    </div>
  );
}

/** The maker's profile photo, or their initials on the night ground. */
function Person({
  placing,
  size,
}: {
  placing: LiveEventPlacing;
  size: 'small' | 'medium' | 'large';
}) {
  return (
    <Avatar
      aria-hidden
      className={cn(
        'border-2 border-titanyum/40',
        size === 'large' && 'size-[min(12vw,14vh)]',
        size === 'medium' && 'size-[min(8vw,9vh)]',
        size === 'small' && 'size-[4.5vh]',
      )}
    >
      {placing.avatarUrl ? <AvatarImage src={placing.avatarUrl} alt="" /> : null}
      <AvatarFallback className={size === 'small' ? 'type-label' : 'type-h3'}>
        {initialsOf(placing.firstName, placing.lastName)}
      </AvatarFallback>
    </Avatar>
  );
}

/**
 * The work, never cropped, on the night passe-partout; hung when it is revealed (the ones
 * on the podium stand still).
 */
function Work({ placing, hang = true }: { placing: LiveEventPlacing; hang?: boolean }) {
  const t = useTranslations('liveEvents.stage.results');
  return (
    <div
      data-reveal={hang ? 'work' : undefined}
      className={cn(
        'flex min-h-0 items-center justify-center',
        hang ? 'h-full' : 'max-h-[26vh] w-full',
      )}
    >
      <div className="flex h-full max-h-full max-w-full items-center justify-center bg-accent p-[1.2vh]">
        {placing.imageUrl ? (
          // A short-lived private link to the work's image: a plain image, never cropped.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={placing.imageUrl}
            alt={t('workAlt', { rank: placing.rank, name: nameOf(placing) })}
            className={cn('max-w-full object-contain', hang ? 'max-h-full' : 'max-h-[24vh]')}
          />
        ) : null}
      </div>
    </div>
  );
}
