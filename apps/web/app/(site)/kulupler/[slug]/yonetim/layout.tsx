import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { NavLink } from '@/components/shell/nav-link';
import { Badge } from '@/components/ui/badge';
import {
  clubInvitesPath,
  clubMembersManagePath,
  clubPath,
  clubPostsManagePath,
  clubSettingsPath,
} from '@/lib/club-paths';
import { clubCompetitionsManagePath } from '@/lib/competition-paths';
import { clubLiveEventsManagePath } from '@/lib/live-event-paths';
import { canManageClub, canWriteClubPosts, loadClub, loadJoinRequests } from '@/lib/clubs';
import { WELCOME_PATH } from '@/lib/paths';
import { requireSession } from '@/lib/session';

/**
 * A club's management (DESIGN.md §5.3): its sections beside the content, plain, no
 * decoration: "Paylaşımlar" (6.5), "Yarışmalar" (6.7), "Üyeler" (6.4, with the waiting
 * requests counted), "Davetler" (6.3) and "Ayarlar". Editors see the posts
 * only; admins and the owner everything. Anyone else gets a 404 here, and the API
 * refuses their writes regardless.
 */
export default async function ClubManageLayout({
  children,
  params,
}: LayoutProps<'/kulupler/[slug]/yonetim'>) {
  const { slug } = await params;
  const me = await requireSession(clubPostsManagePath(slug));
  if (!me.onboarded) redirect(WELCOME_PATH);
  const club = await loadClub(slug);
  if (!club || !canWriteClubPosts(club.viewer.role)) notFound();
  const t = await getTranslations('clubs');

  const admin = canManageClub(club.viewer.role);
  const pending = admin ? ((await loadJoinRequests(club.slug))?.items.length ?? 0) : 0;

  const posts = { href: clubPostsManagePath(club.slug), label: t('manage.nav.posts'), count: 0 };
  const sections = admin
    ? [
        posts,
        {
          href: clubCompetitionsManagePath(club.slug),
          label: t('manage.nav.competitions'),
          count: 0,
        },
        {
          href: clubLiveEventsManagePath(club.slug),
          label: t('manage.nav.liveEvents'),
          count: 0,
        },
        { href: clubMembersManagePath(club.slug), label: t('manage.nav.members'), count: pending },
        { href: clubInvitesPath(club.slug), label: t('manage.nav.invites'), count: 0 },
        { href: clubSettingsPath(club.slug), label: t('manage.nav.settings'), count: 0 },
      ]
    : [posts];

  return (
    <div className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] content-start gap-8 px-(--page-margin) py-8 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12 lg:py-10">
      {/* minmax(0,1fr): the section menu scrolls sideways on phones instead of widening the page. */}
      <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
        <Link
          href={clubPath(club.slug)}
          className="inline-flex items-center gap-2 type-label-info text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('manage.back')}
        </Link>
        <p className="type-title text-balance">{club.name}</p>
        <nav aria-label={t('manage.label')} className="max-lg:border-b">
          <ul className="flex gap-6 overflow-x-auto [scrollbar-width:none] lg:flex-col lg:gap-0">
            {sections.map((item) => (
              <li key={item.href} className="shrink-0">
                <NavLink
                  href={item.href}
                  className="flex h-11 items-center border-transparent type-label whitespace-nowrap text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:text-foreground aria-[current=page]:border-kadmiyum aria-[current=page]:text-foreground max-lg:-mb-px max-lg:border-b-[3px] lg:border-l-[3px] lg:pl-4"
                >
                  {item.label}
                  {item.count > 0 ? (
                    <Badge variant="strong" className="ml-2">
                      <span aria-hidden>{item.count}</span>
                      <span className="sr-only">
                        {t('manage.nav.pending', { count: item.count })}
                      </span>
                    </Badge>
                  ) : null}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="grid max-w-3xl content-start gap-10 pb-12">{children}</div>
    </div>
  );
}
