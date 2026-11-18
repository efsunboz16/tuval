import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { ProfileForm } from '@/components/panel/profile-form';
import { UsernameForm } from '@/components/panel/username-form';
import { AvatarUpload } from '@/components/welcome/avatar-upload';
import { initialsOf } from '@/lib/initials';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panelProfile');
  return { title: t('title') };
}

// /panel/profil (ROADMAP 4.8): photo, name, title, about, links and the username.
export default async function PanelProfilePage() {
  const t = await getTranslations('panelProfile');
  const { profile } = await requireSession('/panel/profil');

  return (
    <>
      <div className="grid gap-2">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      <AvatarUpload
        initialUrl={profile.avatarUrl}
        initials={initialsOf(profile.firstName, profile.lastName)}
      />
      <section aria-labelledby="profile-details" className="grid gap-4 border-t pt-6">
        <h2 id="profile-details" className="type-h4">
          {t('details')}
        </h2>
        <ProfileForm profile={profile} />
      </section>
      <section aria-labelledby="profile-address" className="grid gap-4 border-t pt-6">
        <h2 id="profile-address" className="type-h4">
          {t('address')}
        </h2>
        <UsernameForm profile={profile} />
      </section>
    </>
  );
}
