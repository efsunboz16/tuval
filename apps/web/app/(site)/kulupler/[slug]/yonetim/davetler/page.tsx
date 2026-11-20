import type { ClubInvite } from '@tuval/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { InviteForm } from '@/components/clubs/invite-form';
import { InviteLink, RevokeInvite } from '@/components/clubs/invite-actions';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { inviteQrDataUrl, inviteUrl, loadClubInvites } from '@/lib/invites';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.invites');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The club's invite links (ROADMAP 6.3, ARCHITECTURE.md §8.4): make one, then copy it,
 * show its QR code or revoke it. The layout already checked the role; the API checks again.
 */
export default async function ClubInvitesPage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/davetler'>) {
  const { slug } = await params;
  const invites = await loadClubInvites(slug);
  if (!invites) notFound();
  const t = await getTranslations('clubs.invites');

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>

      <section aria-labelledby="invite-new" className="grid gap-6">
        <h2 id="invite-new" className="type-h4">
          {t('create')}
        </h2>
        <InviteForm slug={slug} />
      </section>

      <section aria-labelledby="invite-list" className="grid gap-6 border-t border-cetvel pt-8">
        <h2 id="invite-list" className="type-h4">
          {t('list.title')}
        </h2>
        {invites.items.length === 0 ? (
          <EmptyState>{t('list.empty')}</EmptyState>
        ) : (
          <ul data-slot="invite-list" className="grid border-t border-cetvel">
            {invites.items.map((invite) => (
              <li key={invite.id} className="border-b border-cetvel py-6">
                <InviteRow slug={slug} invite={invite} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function InviteRow({ slug, invite }: { slug: string; invite: ClubInvite }) {
  const t = await getTranslations('clubs');
  const format = await getFormatter();
  const active = invite.state === 'active';
  const date = (value: string) =>
    format.dateTime(new Date(value), { day: 'numeric', month: 'long', year: 'numeric' });

  const facts = [
    { name: t('invites.list.role'), value: t(`role.${invite.grantsRole}`) },
    {
      name: t('invites.list.uses'),
      value:
        invite.maxUses === null
          ? String(invite.useCount)
          : t('invites.list.usesOf', { count: invite.useCount, max: invite.maxUses }),
    },
    {
      name: t('invites.list.expires'),
      value: invite.expiresAt ? date(invite.expiresAt) : t('invites.list.noExpiry'),
    },
    { name: t('invites.list.created'), value: date(invite.createdAt) },
  ];

  return (
    <article
      data-slot="invite"
      data-state={invite.state}
      aria-label={invite.label ?? t('invites.list.untitled')}
      className="grid gap-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-label">{invite.label ?? t('invites.list.untitled')}</h3>
        <Badge variant={active ? 'strong' : 'outline'}>{t(`invites.state.${invite.state}`)}</Badge>
      </header>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {facts.map((fact) => (
          <div key={fact.name} className="grid gap-0.5">
            <dt className="type-meta text-muted-foreground">{fact.name}</dt>
            <dd className="type-body">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {active ? (
        <>
          <InviteLink url={inviteUrl(invite.token)} />
          <div className="flex flex-wrap items-start justify-between gap-4">
            <details className="group grid gap-3">
              <summary className="cursor-pointer type-label underline-offset-4 hover:underline">
                {t('invites.qr')}
              </summary>
              <div className="mt-3 grid justify-items-start gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- a data URL made on the server */}
                <img
                  src={await inviteQrDataUrl(invite.token)}
                  alt={t('invites.qrAlt')}
                  width={192}
                  height={192}
                  className="size-48 rounded-control border border-cetvel bg-white"
                />
                <p className="type-label-info text-muted-foreground">{t('invites.qrHint')}</p>
              </div>
            </details>
            <RevokeInvite slug={slug} inviteId={invite.id} />
          </div>
        </>
      ) : null}
    </article>
  );
}
