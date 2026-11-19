import { MEDIUMS } from '@tuval/shared';
import { XIcon } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Badge } from '@/components/ui/badge';
import { EXPLORE_VIEWS, exploreHref, SORT_PARAMS, type ExploreFilters } from '@/lib/explore';
import { cn } from '@/lib/utils';

import { MediumSelect } from './medium-select';

/** Same look as the Tabs component (DESIGN.md §6), as links: the state lives in the URL. */
const tabClass =
  'relative -mb-px inline-flex h-11 shrink-0 items-center border-b-[3px] border-transparent px-0.5 type-label whitespace-nowrap text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:text-foreground focus-visible:focus-ring aria-[current=page]:border-kadmiyum aria-[current=page]:text-foreground';

const ALL = 'tumu';

/**
 * Keşfet's filters (ROADMAP 5.4): order as tabs, technique as a select, the tag (it only
 * arrives from a link, e.g. an artwork's tags) as a chip that removes it, and the hanging.
 * Every choice is a URL, so the filtered gallery can be shared and the back button works.
 */
export async function ExploreFilters({ filters }: { filters: ExploreFilters }) {
  const t = await getTranslations('explore');
  const tArt = await getTranslations('art');

  const mediumOptions = [
    { value: ALL, label: t('medium.all'), href: exploreHref({ ...filters, medium: null }) },
    ...MEDIUMS.map((medium) => ({
      value: medium,
      label: tArt(`medium.${medium}`),
      href: exploreHref({ ...filters, medium }),
    })),
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <nav aria-label={t('sort.label')} className="border-b border-border">
          <ul className="flex items-end gap-6 overflow-x-auto [scrollbar-width:none]">
            {SORT_PARAMS.map((sort) => (
              <li key={sort}>
                <Link
                  href={exploreHref({ ...filters, sort })}
                  aria-current={filters.sort === sort ? 'page' : undefined}
                  className={tabClass}
                  scroll={false}
                >
                  {t(`sort.${sort}`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-4">
          <MediumSelect
            label={t('medium.label')}
            options={mediumOptions}
            value={filters.medium ?? ALL}
          />
          <nav aria-label={t('view.label')} className="flex shrink-0 gap-1">
            {EXPLORE_VIEWS.map((view) => (
              <Link
                key={view}
                href={exploreHref({ ...filters, view })}
                aria-current={filters.view === view ? 'page' : undefined}
                scroll={false}
                className={cn(
                  'inline-flex h-10 items-center rounded-control border border-transparent px-3 type-label text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:text-foreground focus-visible:focus-ring',
                  'aria-[current=page]:border-input aria-[current=page]:text-foreground',
                )}
              >
                {t(`view.${view}`)}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      {filters.tag ? (
        <div>
          <Badge asChild variant="outline" className="h-8 gap-1.5 pr-2 type-label">
            <Link
              href={exploreHref({ ...filters, tag: null })}
              aria-label={t('tag.remove', { tag: filters.tag })}
            >
              {t('tag.active', { tag: filters.tag })}
              <XIcon aria-hidden />
            </Link>
          </Badge>
        </div>
      ) : null}
    </div>
  );
}
