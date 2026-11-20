import type { ClubDetail } from '@tuval/shared';
import { BadgeCheckIcon, SettingsIcon } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { clubPostsManagePath } from '@/lib/club-paths';
import { canWriteClubPosts } from '@/lib/clubs';
import { getSession } from '@/lib/session';

import { ClubJoin } from './club-join';
import { ClubLogo } from './club-logo';

/**
 * A club page's top (DESIGN.md §5.3): the cover across the page, then the logo, name,
 * school and city, member count and how one joins. Its state (pending, suspended,
 * private) shows as badges, with a sentence for those who run it. Beside it, how to get
 * in or out (ROADMAP 6.4): join, ask, take a request back, leave.
 */
export async function ClubHeader({ club }: { club: ClubDetail }) {
  const t = await getTranslations('clubs');
  const role = club.viewer.role;
  const signedIn = (await getSession()) !== null;

  return (
    <header className="grid gap-6">
      {club.coverUrl ? (
        // A processed 1920×640 cover (cropping is allowed for covers).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={club.coverUrl}
          alt=""
          width={1920}
          height={640}
          fetchPriority="high"
          className="aspect-[3/1] w-full bg-muted object-cover"
        />
      ) : (
        <div aria-hidden className="aspect-[6/1] w-full border-y border-cetvel bg-gesso" />
      )}

      <div className="grid gap-6 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-end">
        <ClubLogo
          name={club.name}
          logoUrl={club.logoUrl}
          alt={t('logoAlt', { name: club.name })}
          className="size-20 md:size-28"
        />
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            {club.status === 'pending' ? (
              <Badge variant="strong">{t('page.status.pending')}</Badge>
            ) : null}
            {club.status === 'suspended' ? (
              <Badge variant="strong">{t('page.status.suspended')}</Badge>
            ) : null}
            {club.visibility === 'private' ? (
              <Badge variant="outline">{t('page.status.private')}</Badge>
            ) : null}
          </div>
          <h1 className="type-h1 text-balance break-words">
            {club.name}
            {club.verified ? (
              <BadgeCheckIcon
                role="img"
                aria-label={t('verified')}
                className="ml-2 inline size-6 align-[-0.1em] text-payne"
              />
            ) : null}
          </h1>
          <p className="type-body text-muted-foreground">
            {[club.schoolName, club.city].filter(Boolean).join(' · ')}
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1 type-meta text-muted-foreground">
            <span>{t('members', { count: club.memberCount })}</span>
            <span>{t(`page.joinPolicy.${club.joinPolicy}`)}</span>
            {role ? <span>{t('page.yourRole', { role: t(`role.${role}`) })}</span> : null}
          </p>
        </div>
        <div className="grid content-end justify-items-start gap-3 md:justify-items-end">
          {canWriteClubPosts(role) ? (
            <Button asChild variant="outline">
              <Link href={clubPostsManagePath(club.slug)}>
                <SettingsIcon aria-hidden />
                {t('page.manage')}
              </Link>
            </Button>
          ) : null}
          <ClubJoin club={club} signedIn={signedIn} />
        </div>
      </div>

      {club.status === 'pending' ? (
        <p role="status" className="rounded-control border border-foreground px-4 py-3 type-body">
          {t('page.pendingNotice')}
        </p>
      ) : null}
      {club.status === 'suspended' ? (
        <p role="status" className="rounded-control border border-foreground px-4 py-3 type-body">
          {t('page.suspendedNotice')}
        </p>
      ) : null}
    </header>
  );
}
