import { CLUB_STATUSES, SEARCH_QUERY_MAX, type ClubStatus } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { ClubActions } from '@/components/admin/admin-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { fieldClassName, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ADMIN_CLUBS_PATH, loadAdminClubs, oneParam, searchFilter } from '@/lib/admin';
import { clubPath } from '@/lib/club-paths';
import { portfolioPath } from '@/lib/paths';
import { cn } from '@/lib/utils';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.clubs');
  return { title: t('title'), robots: { index: false } };
}

const isStatus = (value: string | undefined): value is ClubStatus =>
  CLUB_STATUSES.some((status) => status === value);

/** Clubs in any state (ROADMAP 6.9): approve the waiting, verify, suspend. */
export default async function AdminClubsPage({ searchParams }: PageProps<'/admin/kulupler'>) {
  const params = await searchParams;
  const requested = oneParam(params.durum);
  const status = isStatus(requested) ? requested : undefined;
  const q = oneParam(params.q);
  const cursor = oneParam(params.devam) ?? null;
  const page = await loadAdminClubs({ status, q: searchFilter(q), cursor });
  if (!page) notFound();
  const t = await getTranslations('admin.clubs');
  const format = await getFormatter();
  const keep = new URLSearchParams(
    Object.entries({ durum: status, q }).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  );
  const firstHref = keep.size > 0 ? `${ADMIN_CLUBS_PATH}?${keep}` : ADMIN_CLUBS_PATH;

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>
      <form
        action={ADMIN_CLUBS_PATH}
        method="get"
        role="search"
        aria-label={t('filters')}
        className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end"
      >
        <div className="grid gap-2">
          <Label htmlFor="admin-clubs-q">{t('q')}</Label>
          <Input
            id="admin-clubs-q"
            name="q"
            type="search"
            defaultValue={q}
            maxLength={SEARCH_QUERY_MAX}
            autoComplete="off"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="admin-clubs-status">{t('statusLabel')}</Label>
          <select
            id="admin-clubs-status"
            name="durum"
            defaultValue={status ?? ''}
            className={cn(fieldClassName, 'h-10')}
          >
            <option value="">{t('all')}</option>
            {CLUB_STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`status.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="outline">
          {t('apply')}
        </Button>
      </form>
      {page.items.length === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <ul data-slot="admin-clubs" className="grid border-t border-cetvel">
          {page.items.map((club) => (
            <li
              key={club.id}
              data-slot="admin-club"
              data-status={club.status}
              className="grid gap-3 border-b border-cetvel py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
            >
              <div className="grid gap-1">
                <p className="flex flex-wrap items-center gap-2">
                  <Link
                    href={clubPath(club.slug)}
                    className="type-title underline-offset-4 hover:underline"
                  >
                    {club.name}
                  </Link>
                  <Badge variant={club.status === 'active' ? 'outline' : 'strong'}>
                    {t(`status.${club.status}`)}
                  </Badge>
                  {club.verified ? <Badge variant="outline">{t('verified')}</Badge> : null}
                </p>
                <p className="type-label-info text-muted-foreground">
                  {[club.schoolName, club.city].filter(Boolean).join(' · ')}
                  {' · '}
                  {t('members', { count: club.memberCount })}
                  {' · '}
                  {format.dateTime(new Date(club.createdAt), { dateStyle: 'medium' })}
                </p>
                {club.owner ? (
                  <p className="type-label-info text-muted-foreground">
                    {t('owner')}{' '}
                    <Link
                      href={portfolioPath(club.owner.username)}
                      className="underline underline-offset-4"
                    >
                      {club.owner.name}
                    </Link>
                  </p>
                ) : null}
              </div>
              <ClubActions
                clubId={club.id}
                name={club.name}
                status={club.status}
                verified={club.verified}
              />
            </li>
          ))}
        </ul>
      )}
      <nav className="flex flex-wrap gap-6 type-label">
        {cursor ? (
          <Link href={firstHref} className="underline underline-offset-4">
            {t('first')}
          </Link>
        ) : null}
        {page.nextCursor ? (
          <Link
            href={`${ADMIN_CLUBS_PATH}?${new URLSearchParams([...keep, ['devam', page.nextCursor]])}`}
            className="underline underline-offset-4"
          >
            {t('more')}
          </Link>
        ) : null}
      </nav>
    </>
  );
}
