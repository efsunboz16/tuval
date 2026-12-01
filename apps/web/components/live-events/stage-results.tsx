'use client';

import type { LiveEventPlacing, LiveEventState } from '@tuval/shared';
import { useFormatter, useTranslations } from 'next-intl';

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

/**
 * The results on the stage (ROADMAP 11.5, EVENTS.md §3.7): the first five, revealed one
 * at a time from the fifth up. The place just revealed takes the stage, large and
 * uncropped, with the name and the score; those before it wait in a row below. Once the
 * first is out, all five stand together, the first the largest. Each reveal hangs the work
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

  const finished = state.status === 'finished';
  const [latest, ...earlier] = results.placings;
  if (!latest) return null;

  if (finished) {
    const [first, ...rest] = results.placings;
    if (!first) return null;
    return (
      <div
        data-slot="live-event-podium"
        className="grid min-h-0 flex-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-[2vh] px-[3vw] py-[2vh]"
      >
        <Spotlight placing={first} line={scoreLine(first)} large />
        <ol className="grid min-h-0 grid-cols-2 gap-[2vw] lg:grid-cols-4">
          {rest.map((placing) => (
            <li
              key={placing.submissionId}
              className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-[1vh]"
            >
              <Work placing={placing} hang={false} />
              <div className="grid gap-[0.5vh]">
                <p className="type-h3 tabular-nums">{t('place', { rank: placing.rank })}</p>
                <p className="type-body">{nameOf(placing)}</p>
                <p className="type-label-info text-muted-foreground tabular-nums">
                  {scoreLine(placing)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    );
  }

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
            <li key={placing.submissionId} className="flex items-baseline gap-3">
              <span className="type-h3 tabular-nums">{t('place', { rank: placing.rank })}</span>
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

/** A place in full: the work on its passe-partout, and beside it the place and the name. */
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
      <div data-reveal="label" className="grid content-center gap-[2vh]">
        <p
          className={`type-poster leading-none tabular-nums ${large ? 'text-[min(22vw,30vh)] text-kadmiyum' : 'text-[min(16vw,22vh)]'}`}
        >
          {t('place', { rank: placing.rank })}
        </p>
        <p className="type-h1">{nameOf(placing)}</p>
        <p className="type-h3 text-muted-foreground tabular-nums">{line}</p>
      </div>
    </div>
  );
}

/**
 * The work, never cropped, on the night passe-partout; hung when it is revealed (the four
 * below the first, shown already, stay still on the podium).
 */
function Work({ placing, hang = true }: { placing: LiveEventPlacing; hang?: boolean }) {
  const t = useTranslations('liveEvents.stage.results');
  return (
    <div
      data-reveal={hang ? 'work' : undefined}
      className="flex h-full min-h-0 items-center justify-center"
    >
      <div className="flex h-full max-h-full max-w-full items-center justify-center bg-accent p-[1.2vh]">
        {placing.imageUrl ? (
          // A short-lived private link to the work's image: a plain image, never cropped.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={placing.imageUrl}
            alt={t('workAlt', { rank: placing.rank, name: nameOf(placing) })}
            className="max-h-full max-w-full object-contain"
          />
        ) : null}
      </div>
    </div>
  );
}
