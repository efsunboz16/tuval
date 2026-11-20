import type { ClubSummary, SearchClub } from '@tuval/shared';
import { BadgeCheckIcon } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { clubPath } from '@/lib/club-paths';

import { ClubLogo } from './club-logo';

type ListedClub = SearchClub &
  Partial<Pick<ClubSummary, 'memberCount' | 'verified' | 'schoolType'>>;

/**
 * Clubs in a ruled grid on paper (DESIGN.md §2.1, §5.3): logo, name, school and city, how
 * many members. The directory and search both list them so. Pages loaded later stack as
 * further lists; each cell draws its right and bottom rule, the container the top one.
 */
export async function ClubList({ clubs }: { clubs: ListedClub[] }) {
  const t = await getTranslations('clubs');
  return (
    <ul data-slot="club-list" className="grid border-l border-cetvel sm:grid-cols-2 lg:grid-cols-3">
      {clubs.map((club) => (
        <li
          key={club.slug}
          className="relative flex gap-4 border-r border-b border-cetvel p-4 has-[a:focus-visible]:focus-ring"
        >
          <ClubLogo name={club.name} logoUrl={club.logoUrl} className="size-16" />
          <div className="grid min-w-0 content-start gap-1">
            <h2 className="type-title text-balance">
              <Link
                href={clubPath(club.slug)}
                className="after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:shadow-none"
              >
                {club.name}
              </Link>
              {club.verified ? (
                <BadgeCheckIcon
                  role="img"
                  aria-label={t('verified')}
                  className="ml-1.5 inline size-4 align-[-0.125em] text-payne"
                />
              ) : null}
            </h2>
            <p className="type-label-info text-muted-foreground">
              {[club.schoolName, club.city].filter(Boolean).join(' · ')}
            </p>
            {club.memberCount !== undefined ? (
              <p className="type-meta text-muted-foreground">
                {t('members', { count: club.memberCount })}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
