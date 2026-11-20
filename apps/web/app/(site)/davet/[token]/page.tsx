import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { FormMessage } from '@/components/auth/fields';
import { ClubLogo } from '@/components/clubs/club-logo';
import { JoinButton } from '@/components/clubs/join-button';
import { Button } from '@/components/ui/button';
import { clubPath, invitePath } from '@/lib/club-paths';
import { loadInvitePreview } from '@/lib/invites';
import { signInPathFor, withNext } from '@/lib/paths';
import { getSession } from '@/lib/session';

/** The link is a capability: never indexed, never cached, nothing in Referer (next.config.ts). */
export async function generateMetadata({ params }: PageProps<'/davet/[token]'>): Promise<Metadata> {
  const { token } = await params;
  const preview = await loadInvitePreview(token);
  const t = await getTranslations('invite');
  return {
    title: preview ? t('metaTitle', { club: preview.club.name }) : t('title'),
    robots: { index: false, follow: false },
  };
}

/**
 * An invite link (ROADMAP 6.3, ARCHITECTURE.md §8.4): the club it leads to, then what
 * the visitor can do. Without a session: sign in or sign up, and come back here. With
 * one: "Kulübe katıl", pressed on purpose. A link that stopped working says why.
 */
export default async function InvitePage({ params }: PageProps<'/davet/[token]'>) {
  const { token } = await params;
  const [preview, me] = await Promise.all([loadInvitePreview(token), getSession()]);
  if (!preview) notFound();
  const t = await getTranslations('invite');
  const tClubs = await getTranslations('clubs');
  const { club } = preview;
  const here = invitePath(token);

  return (
    <div className="mx-auto grid w-full max-w-xl content-start gap-8 px-(--page-margin) py-12 lg:py-16">
      <section
        data-slot="invite-preview"
        aria-labelledby="invite-club"
        className="grid justify-items-start gap-6 border border-cetvel bg-card p-6 sm:p-8"
      >
        <p className="type-meta text-muted-foreground">{t('eyebrow')}</p>
        <div className="flex items-center gap-4">
          <ClubLogo name={club.name} logoUrl={club.logoUrl} className="size-16 sm:size-20" />
          <div className="grid gap-1">
            <h1 id="invite-club" className="type-h2 text-balance break-words">
              {club.name}
            </h1>
            <p className="type-body text-muted-foreground">
              {[club.schoolName, club.city].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        <p className="type-meta text-muted-foreground">
          {tClubs('members', { count: club.memberCount })}
        </p>

        {preview.viewer.role ? (
          <div className="grid gap-4">
            <p className="type-body">{t('alreadyMember')}</p>
            <Button asChild variant="outline">
              <Link href={clubPath(club.slug)}>{t('goToClub')}</Link>
            </Button>
          </div>
        ) : preview.state !== 'active' ? (
          <FormMessage tone="error">{t(`state.${preview.state}`)}</FormMessage>
        ) : (
          <div className="grid w-full gap-4">
            <p className="type-body">{t('lead', { role: t(`roles.${preview.grantsRole}`) })}</p>
            <p className="type-label-info text-muted-foreground">{t('visible')}</p>
            {me ? (
              <JoinButton token={token} slug={club.slug} />
            ) : (
              <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-center">
                <Button asChild size="lg">
                  <Link href={signInPathFor(here)}>{t('signIn')}</Link>
                </Button>
                <Link
                  href={withNext('/kayit', here)}
                  className="type-label underline underline-offset-4"
                >
                  {t('signUp')}
                </Link>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
