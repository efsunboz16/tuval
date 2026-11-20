import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { MemberActions, RequestActions, UnbanButton } from '@/components/clubs/member-actions';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { assignableRoles, loadClub, loadClubMembers, loadJoinRequests } from '@/lib/clubs';
import { initialsOf } from '@/lib/initials';
import { portfolioPath } from '@/lib/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.manageMembers');
  return { title: t('title'), robots: { index: false } };
}

interface Person {
  username: string;
  firstName: string;
  lastName: string;
  title: string | null;
  avatarUrl: string | null;
}

/** A person in a ruled row: their picture, name and portfolio link, then what can be done. */
function PersonRow({
  person,
  meta,
  children,
}: {
  person: Person;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  const name = `${person.firstName} ${person.lastName}`.trim();
  return (
    <li className="grid gap-4 border-b border-cetvel py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="flex min-w-0 items-start gap-3">
        <Avatar className="size-10" aria-hidden="true">
          {person.avatarUrl ? <AvatarImage src={person.avatarUrl} alt="" /> : null}
          <AvatarFallback>{initialsOf(person.firstName, person.lastName)}</AvatarFallback>
        </Avatar>
        <div className="grid min-w-0 gap-0.5">
          <Link
            href={portfolioPath(person.username)}
            className="truncate type-label underline-offset-4 hover:underline"
          >
            {name}
          </Link>
          <p className="truncate type-label-info text-muted-foreground">
            @{person.username}
            {person.title ? ` · ${person.title}` : ''}
          </p>
          {meta}
        </div>
      </div>
      {children}
    </li>
  );
}

/**
 * The club's people (ROADMAP 6.4): waiting requests to answer, the members with their
 * roles, and the banned. The layout already checked that the viewer runs the club; the
 * controls offered follow their role, and the API checks every press again.
 */
export default async function ClubMembersPage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/uyeler'>) {
  const { slug } = await params;
  const [club, requests, members, banned] = await Promise.all([
    loadClub(slug),
    loadJoinRequests(slug),
    loadClubMembers(slug),
    loadClubMembers(slug, 'banned'),
  ]);
  if (!club || !requests || !members || !banned) notFound();
  const t = await getTranslations('clubs');
  const format = await getFormatter();
  const viewer = club.viewer.role;
  const fullName = (person: Person) => `${person.firstName} ${person.lastName}`.trim();

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('manageMembers.title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">
          {t(`manageMembers.intro.${club.joinPolicy}`)}
        </p>
      </div>

      <section aria-labelledby="members-requests" className="grid gap-4">
        <h2 id="members-requests" className="flex items-center gap-2 type-h4">
          {t('manageMembers.requests')}
          {requests.items.length > 0 ? (
            <Badge variant="strong">{requests.items.length}</Badge>
          ) : null}
        </h2>
        {requests.items.length === 0 ? (
          <EmptyState>{t('manageMembers.noRequests')}</EmptyState>
        ) : (
          <ul data-slot="join-requests" className="grid border-t border-cetvel">
            {requests.items.map((request) => (
              <PersonRow
                key={request.id}
                person={request}
                meta={
                  <>
                    <p className="type-meta text-muted-foreground">
                      {t('manageMembers.asked', {
                        date: format.dateTime(new Date(request.createdAt), {
                          day: 'numeric',
                          month: 'long',
                        }),
                      })}
                    </p>
                    {request.message ? (
                      <p className="mt-1 max-w-[60ch] type-body whitespace-pre-line">
                        {request.message}
                      </p>
                    ) : null}
                  </>
                }
              >
                <RequestActions slug={slug} requestId={request.id} name={fullName(request)} />
              </PersonRow>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="members-list" className="grid gap-4 border-t border-cetvel pt-8">
        <h2 id="members-list" className="type-h4">
          {t('manageMembers.members')}
        </h2>
        <ul data-slot="manage-members" className="grid border-t border-cetvel">
          {members.items.map((member) => {
            const roles = assignableRoles(viewer, member.role);
            return (
              <PersonRow
                key={member.userId}
                person={member}
                meta={
                  roles.length === 0 ? (
                    <p className="type-meta text-muted-foreground">{t(`role.${member.role}`)}</p>
                  ) : null
                }
              >
                {roles.length > 0 ? (
                  <MemberActions
                    slug={slug}
                    userId={member.userId}
                    name={fullName(member)}
                    role={member.role}
                    roles={roles}
                  />
                ) : null}
              </PersonRow>
            );
          })}
        </ul>
        {members.nextCursor ? (
          <p className="type-label-info text-muted-foreground">
            {t('page.membersMore', { count: members.items.length })}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="members-banned" className="grid gap-4 border-t border-cetvel pt-8">
        <h2 id="members-banned" className="type-h4">
          {t('manageMembers.banned')}
        </h2>
        {banned.items.length === 0 ? (
          <EmptyState>{t('manageMembers.noBanned')}</EmptyState>
        ) : (
          <ul data-slot="banned-members" className="grid border-t border-cetvel">
            {banned.items.map((person) => (
              <PersonRow key={person.userId} person={person}>
                <UnbanButton slug={slug} userId={person.userId} name={fullName(person)} />
              </PersonRow>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
