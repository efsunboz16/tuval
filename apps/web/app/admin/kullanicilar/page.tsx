import { SEARCH_QUERY_MAX, USER_STATUSES, type UserStatus } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { UserActions } from '@/components/admin/admin-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { fieldClassName, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ADMIN_USERS_PATH, loadAdminUsers, oneParam, searchFilter } from '@/lib/admin';
import { portfolioPath } from '@/lib/paths';
import { cn } from '@/lib/utils';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.users');
  return { title: t('title'), robots: { index: false } };
}

const isStatus = (value: string | undefined): value is UserStatus =>
  USER_STATUSES.some((status) => status === value);

/** Accounts by name or username (ROADMAP 6.9): suspend, lift. No emails here. */
export default async function AdminUsersPage({ searchParams }: PageProps<'/admin/kullanicilar'>) {
  const params = await searchParams;
  const requested = oneParam(params.durum);
  const status = isStatus(requested) ? requested : undefined;
  const q = oneParam(params.q);
  const cursor = oneParam(params.devam) ?? null;
  const page = await loadAdminUsers({ status, q: searchFilter(q), cursor });
  if (!page) notFound();
  const t = await getTranslations('admin.users');
  const format = await getFormatter();
  const keep = new URLSearchParams(
    Object.entries({ durum: status, q }).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  );
  const firstHref = keep.size > 0 ? `${ADMIN_USERS_PATH}?${keep}` : ADMIN_USERS_PATH;

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>
      <form
        action={ADMIN_USERS_PATH}
        method="get"
        role="search"
        aria-label={t('filters')}
        className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end"
      >
        <div className="grid gap-2">
          <Label htmlFor="admin-users-q">{t('q')}</Label>
          <Input
            id="admin-users-q"
            name="q"
            type="search"
            defaultValue={q}
            maxLength={SEARCH_QUERY_MAX}
            autoComplete="off"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="admin-users-status">{t('statusLabel')}</Label>
          <select
            id="admin-users-status"
            name="durum"
            defaultValue={status ?? ''}
            className={cn(fieldClassName, 'h-10')}
          >
            <option value="">{t('all')}</option>
            {USER_STATUSES.map((value) => (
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
        <ul data-slot="admin-users" className="grid border-t border-cetvel">
          {page.items.map((person) => (
            <li
              key={person.userId}
              data-slot="admin-user"
              data-status={person.status}
              className="grid gap-3 border-b border-cetvel py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
            >
              <div className="grid gap-1">
                <p className="flex flex-wrap items-center gap-2">
                  <Link
                    href={portfolioPath(person.username)}
                    className="type-title underline-offset-4 hover:underline"
                  >
                    {person.name}
                  </Link>
                  {person.status !== 'active' ? (
                    <Badge variant="strong">{t(`status.${person.status}`)}</Badge>
                  ) : null}
                  {person.platformRole !== 'user' ? (
                    <Badge variant="outline">{t(`roles.${person.platformRole}`)}</Badge>
                  ) : null}
                </p>
                <p className="type-label-info text-muted-foreground">
                  @{person.username}
                  {' · '}
                  {t('joined', {
                    date: format.dateTime(new Date(person.createdAt), { dateStyle: 'medium' }),
                  })}
                </p>
              </div>
              {person.platformRole === 'admin' ? null : (
                <UserActions userId={person.userId} name={person.name} status={person.status} />
              )}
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
            href={`${ADMIN_USERS_PATH}?${new URLSearchParams([...keep, ['devam', page.nextCursor]])}`}
            className="underline underline-offset-4"
          >
            {t('more')}
          </Link>
        ) : null}
      </nav>
    </>
  );
}
