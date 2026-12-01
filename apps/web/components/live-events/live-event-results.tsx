import type { LiveEventArchive } from '@tuval/shared';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';

import { ArtworkImage } from '@/components/art/artwork-image';
import { artworkPath, postPath, portfolioPath } from '@/lib/paths';

/**
 * A finished event's results (ROADMAP 11.5, EVENTS.md §3.8): the first five with their
 * names, averages and votes, then how many took part. A work shows only when its own
 * visibility allows (event works start private: the artist decides); never cropped.
 * Someone who sent a work sees their own place.
 */
export async function LiveEventResults({ results }: { results: LiveEventArchive }) {
  const t = await getTranslations('liveEvents.results');
  const format = await getFormatter();
  const average = (value: number | null, votes: number) =>
    value === null
      ? t('noVotes')
      : t('score', {
          average: format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
          votes,
        });

  return (
    <section
      data-slot="live-event-results"
      aria-labelledby="live-event-results"
      className="grid gap-6"
    >
      <div className="grid gap-1">
        <h2 id="live-event-results" className="type-h3">
          {t('title')}
        </h2>
        <p className="type-body text-muted-foreground">
          {t('counts', { works: results.submissionCount, votes: results.voteCount })}
        </p>
      </div>

      {results.mine ? (
        <p data-slot="live-event-mine" className="border-l-2 border-kadmiyum pl-4 type-body">
          {results.mine.rank === null
            ? t('mineHidden')
            : t('mine', {
                rank: results.mine.rank,
                count: results.rankedCount,
                score: average(results.mine.average, results.mine.voteCount),
              })}
        </p>
      ) : null}

      {results.placings.length === 0 ? (
        <p className="type-body text-muted-foreground">{t('none')}</p>
      ) : (
        <ol className="grid border-t border-cetvel">
          {results.placings.map((placing) => {
            const name = `${placing.firstName} ${placing.lastName}`.trim();
            return (
              <li
                key={placing.userId}
                className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-4 border-b border-cetvel py-4 sm:grid-cols-[4.5rem_minmax(0,1fr)_10rem]"
              >
                <span className="type-h2 tabular-nums">{t('place', { rank: placing.rank })}</span>
                <div className="grid gap-1">
                  <Link
                    href={portfolioPath(placing.username)}
                    className="w-fit type-label underline-offset-4 hover:underline"
                  >
                    {name}
                  </Link>
                  <span className="type-label-info text-muted-foreground tabular-nums">
                    {average(placing.average, placing.voteCount)}
                  </span>
                  {placing.artwork ? null : (
                    <span className="type-label-info text-muted-foreground">{t('private')}</span>
                  )}
                </div>
                {placing.artwork ? (
                  <Link
                    href={artworkPath(placing.username, placing.artwork.slug)}
                    className="col-span-2 sm:col-span-1"
                  >
                    <ArtworkImage
                      image={placing.artwork.image}
                      alt={t('workAlt', { title: placing.artwork.title, name })}
                      sizes="10rem"
                      className="w-full"
                    />
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {results.resultsPostSlug ? (
        <Link
          href={postPath(results.resultsPostSlug)}
          className="w-fit type-label underline-offset-4 hover:underline"
        >
          {t('post')}
        </Link>
      ) : null}
    </section>
  );
}
