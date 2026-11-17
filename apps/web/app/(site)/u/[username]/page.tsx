import type { PublicProfile } from '@tuval/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cache } from 'react';

import { WallSurface } from '@/components/shell/wall-surface';
import { api } from '@/lib/api';
import { requestCookieHeader } from '@/lib/session';

// Reached as /@username (see proxy.ts). A bare profile for now; the real portfolio
// (blocks, wall colour, artworks) is ROADMAP 4.6.

const loadProfile = cache(async (username: string): Promise<PublicProfile | null> => {
  // The cookie is forwarded so owners can see their own unpublished profile.
  const res = await api.profiles[':username'].$get(
    { param: { username } },
    { headers: { cookie: await requestCookieHeader() } },
  );
  // Read the status as a plain number: the typed client only knows the documented ones.
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 404) return null;
  throw new Error(`GET /profiles/:username failed with ${status}`);
});

export async function generateMetadata({ params }: PageProps<'/u/[username]'>): Promise<Metadata> {
  const { username } = await params;
  const profile = await loadProfile(decodeURIComponent(username));
  if (!profile) return {};

  return {
    title: `${profile.firstName} ${profile.lastName}`.trim(),
    ...(profile.title ? { description: profile.title } : {}),
    ...(profile.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function ProfilePage({ params }: PageProps<'/u/[username]'>) {
  const t = await getTranslations('profile');
  const { username } = await params;
  const profile = await loadProfile(decodeURIComponent(username));
  if (!profile) notFound();

  const fullName = `${profile.firstName} ${profile.lastName}`.trim();

  return (
    // The portfolio is the artist's room: the page takes their wall colour.
    <WallSurface wall={profile.wall}>
      <div className="mx-auto grid max-w-3xl gap-4 px-(--page-margin) py-10">
        {profile.avatarUrl ? (
          // Already a processed 512 px WebP from our storage; next/image is not used for it.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.avatarUrl}
            alt={t('avatarAlt', { name: fullName })}
            width={128}
            height={128}
            className="size-32 rounded-full object-cover"
          />
        ) : null}
        <h1 className="type-display">{fullName}</h1>
        <p className="text-muted-foreground">@{profile.username}</p>
        {profile.title ? <p>{profile.title}</p> : null}
        {profile.bio ? <p className="whitespace-pre-line">{profile.bio}</p> : null}
        <p className="type-body border-t pt-4">{profile.isOwner ? t('emptyOwn') : t('empty')}</p>
      </div>
    </WallSurface>
  );
}
