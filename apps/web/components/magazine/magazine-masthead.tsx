import { POST_COVER_SIZE, type PostSummary } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { postPath } from '@/lib/paths';

import { MastheadMotion } from './masthead-motion';

/**
 * The magazine's opening (DESIGN.md §5.3, Numéro reference): "Magazin" at poster size,
 * left-aligned, and the lead covers over the lower half of the title on wide screens
 * (§7.2-7 lifts them further as the page scrolls). On phones and with reduced motion
 * the covers sit under the title, side by side in a strip that scrolls sideways.
 */
export async function MagazineMasthead({ covers }: { covers: PostSummary[] }) {
  const t = await getTranslations('magazine');

  return (
    <header className="grid grid-cols-[minmax(0,1fr)]">
      <h1 className="type-poster">{t('title')}</h1>
      {covers.length > 0 ? (
        // 40 % of the poster's size, as a negative margin: the covers overlap its lower part
        // and the word stays readable.
        <div className="mt-6 md:motion-safe:-mt-[clamp(29px,4.8vw,70px)]">
          <MastheadMotion>
            <ul
              aria-label={t('covers')}
              className="-mx-(--page-margin) flex snap-x snap-mandatory scroll-px-(--page-margin) gap-4 overflow-x-auto px-(--page-margin) pb-2 [scrollbar-width:none] md:mx-0 md:ml-[18%] md:grid md:grid-cols-3 md:gap-6 md:overflow-visible md:px-0"
            >
              {covers.map((post, index) => (
                <li key={post.id} className="w-[72%] shrink-0 snap-start md:w-auto">
                  <Link href={postPath(post.slug)} className="group grid gap-3">
                    {/* A cover, not an artwork: a plain image at its fixed shape (CLAUDE.md). */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={post.coverUrl ?? ''}
                      alt=""
                      width={POST_COVER_SIZE.width}
                      height={POST_COVER_SIZE.height}
                      // The first cover is part of the first screen.
                      loading={index === 0 ? 'eager' : 'lazy'}
                      fetchPriority={index === 0 ? 'high' : undefined}
                      decoding="async"
                      className="aspect-[16/10] w-full bg-muted object-cover"
                    />
                    <span className="line-clamp-2 type-label group-hover:underline group-hover:underline-offset-4">
                      {post.title}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </MastheadMotion>
        </div>
      ) : null}
    </header>
  );
}
