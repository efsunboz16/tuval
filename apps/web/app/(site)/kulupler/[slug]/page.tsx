import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { initialsOf } from '@/lib/initials';
import { cn } from '@/lib/utils';
import { ProfileCard } from '@/components/art/profile-card';
import { ClubGallery } from '@/components/clubs/club-gallery';
import { ClubHeader } from '@/components/clubs/club-header';
import { ClubPosts } from '@/components/clubs/club-posts';
import { ClubTabPagination } from '@/components/clubs/tab-pagination';
import { CompetitionGrid } from '@/components/competitions/competition-grid';
import { LiveEventGrid } from '@/components/live-events/live-event-grid';
import { ReportButton } from '@/components/reports/report-button';
import { EmptyState } from '@/components/ui/empty-state';
import { LinkTabs } from '@/components/ui/link-tabs';
import { clubPath } from '@/lib/club-paths';
import { loadClubCompetitions } from '@/lib/competitions';
import { loadClubLiveEvents } from '@/lib/live-events';
import {
  CLUB_TABS,
  clubTabHref,
  loadClub,
  loadClubArtworkCandidates,
  loadClubArtworks,
  loadClubMembers,
  loadClubPosts,
  parseClubPage,
  parseClubTab,
  type ClubTab,
} from '@/lib/clubs';
import { signInPathFor } from '@/lib/paths';
import { getSession } from '@/lib/session';

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<'/kulupler/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const club = await loadClub(slug);
  if (!club) return {};
  const query = await searchParams;
  const listed =
    club.status === 'active' &&
    club.visibility === 'public' &&
    parseClubTab(query) === 'paylasimlar';
  const canonical = clubPath(club.slug);
  const description = club.description ?? `${club.schoolName}${club.city ? ` · ${club.city}` : ''}`;
  return {
    title: club.name,
    description,
    alternates: { canonical },
    openGraph: {
      url: canonical,
      title: club.name,
      description,
      ...(club.coverUrl ? { images: [{ url: club.coverUrl, width: 1920, height: 640 }] } : {}),
    },
    // Private and pending clubs, and the other tabs, stay out of search engines.
    ...(listed && parseClubPage(query) === 1 ? {} : { robots: { index: false, follow: true } }),
  };
}

/**
 * A club's page (DESIGN.md §5.3, ROADMAP 6.2) on paper: its header, what it is about in
 * ruled cells, then the tabs. The API decides who sees the club at all (private and
 * pending clubs answer 404 to outsiders) and who sees which posts and the members.
 */
export default async function ClubPage({ params, searchParams }: PageProps<'/kulupler/[slug]'>) {
  const { slug } = await params;
  const query = await searchParams;
  const club = await loadClub(slug);
  if (!club) notFound();
  const tab = parseClubTab(query);
  const t = await getTranslations('clubs');
  const format = await getFormatter();
  const session = await getSession();

  const about = [
    { name: t('page.school'), value: `${club.schoolName} · ${t(`schoolType.${club.schoolType}`)}` },
    club.city ? { name: t('page.city'), value: club.city } : null,
    {
      name: t('page.founded'),
      value: format.dateTime(new Date(club.createdAt), { month: 'long', year: 'numeric' }),
    },
  ].filter((field) => field !== null);

  return (
    <div className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-10 px-(--page-margin) py-8 lg:gap-12 lg:py-10">
      <ClubHeader club={club} />

      <section
        aria-label={t('page.about')}
        className={cn(
          'grid border-t border-l border-cetvel',
          club.description && 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]',
        )}
      >
        {club.description ? (
          <div className="grid content-start gap-2 border-r border-b border-cetvel p-4 md:p-6">
            <h2 className="type-meta text-muted-foreground">{t('page.about')}</h2>
            <p className="max-w-[60ch] type-prose whitespace-pre-line">{club.description}</p>
          </div>
        ) : null}
        {/* Without a description the record runs across the page in one row. */}
        <dl className={cn('grid content-start', !club.description && 'sm:grid-cols-3')}>
          {about.map((field) => (
            <div
              key={field.name}
              className="grid gap-0.5 border-r border-b border-cetvel px-4 py-3"
            >
              <dt className="type-meta text-muted-foreground">{field.name}</dt>
              <dd className="type-body">{field.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label={t(`page.tabs.${tab}`)} className="grid grid-cols-[minmax(0,1fr)] gap-2">
        <LinkTabs
          label={t('page.tabs.label')}
          items={CLUB_TABS.map((item) => ({
            href: clubTabHref(club.slug, item),
            label: t(`page.tabs.${item}`),
            current: item === tab,
          }))}
        />
        <ClubTabContent
          slug={club.slug}
          tab={tab}
          page={parseClubPage(query)}
          canAddArtworks={club.viewer.role !== null && club.status !== 'suspended'}
        />
      </section>
      {club.viewer.role === 'owner' ? null : (
        <div className="flex justify-end">
          <ReportButton
            targetType="club"
            targetRef={club.slug}
            signInHref={session ? null : signInPathFor(clubPath(club.slug))}
          />
        </div>
      )}
    </div>
  );
}

async function ClubTabContent({
  slug,
  tab,
  page,
  canAddArtworks,
}: {
  slug: string;
  tab: ClubTab;
  page: number;
  /** An active member of a club that takes writes. */
  canAddArtworks: boolean;
}) {
  const t = await getTranslations('clubs');
  const tEvents = await getTranslations('liveEvents');
  switch (tab) {
    case 'paylasimlar':
      return <ClubPosts slug={slug} page={await loadClubPosts(slug, page)} />;
    case 'galeri': {
      const [artworks, candidates] = await Promise.all([
        loadClubArtworks(slug, page),
        canAddArtworks ? loadClubArtworkCandidates(slug) : null,
      ]);
      return <ClubGallery slug={slug} page={artworks} candidates={candidates} />;
    }
    case 'yarismalar': {
      const competitions = await loadClubCompetitions(slug, page);
      if (competitions.items.length === 0) {
        return <EmptyState>{t('page.competitionsEmpty')}</EmptyState>;
      }
      return (
        <div className="grid grid-cols-[minmax(0,1fr)] py-6">
          <CompetitionGrid competitions={competitions.items} />
          <ClubTabPagination
            slug={slug}
            tab="yarismalar"
            page={competitions.page}
            pageCount={competitions.pageCount}
          />
        </div>
      );
    }
    case 'etkinlikler': {
      const [upcoming, past] = await Promise.all([
        loadClubLiveEvents(slug, 'upcoming', page),
        loadClubLiveEvents(slug, 'past'),
      ]);
      if (upcoming.items.length === 0 && past.items.length === 0) {
        return <EmptyState>{t('page.liveEventsEmpty')}</EmptyState>;
      }
      return (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 py-6">
          {upcoming.items.length > 0 ? (
            <div className="grid grid-cols-[minmax(0,1fr)]">
              <LiveEventGrid events={upcoming.items} />
              <ClubTabPagination
                slug={slug}
                tab="etkinlikler"
                page={upcoming.page}
                pageCount={upcoming.pageCount}
              />
            </div>
          ) : (
            <EmptyState>{t('page.liveEventsEmpty')}</EmptyState>
          )}
          {past.items.length > 0 ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
              <h3 className="type-h4">{tEvents('sections.past')}</h3>
              <LiveEventGrid events={past.items} />
            </div>
          ) : null}
        </div>
      );
    }
    case 'uyeler': {
      const members = await loadClubMembers(slug);
      if (!members) return <EmptyState>{t('page.membersHidden')}</EmptyState>;
      return (
        <div className="grid gap-4 py-6">
          <ul data-slot="club-members" className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {members.items.map((member) => (
              <li key={member.userId}>
                <ProfileCard
                  username={member.username}
                  name={`${member.firstName} ${member.lastName}`.trim()}
                  title={member.title}
                  avatarUrl={member.avatarUrl}
                  initials={initialsOf(member.firstName, member.lastName)}
                  role={t(`role.${member.role}`)}
                />
              </li>
            ))}
          </ul>
          {members.nextCursor ? (
            <p className="type-label-info text-muted-foreground">
              {t('page.membersMore', { count: members.items.length })}
            </p>
          ) : null}
        </div>
      );
    }
  }
}
