import { BRAND } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Button } from '@/components/ui/button';
import { getSession } from '@/lib/session';

import { UserMenu } from './user-menu';

function initialsOf(firstName: string, lastName: string): string {
  const first = Array.from(firstName)[0] ?? '';
  const last = Array.from(lastName)[0] ?? '';
  return `${first}${last}`.toLocaleUpperCase('tr-TR') || '?';
}

// Plain bar until the real shell (ROADMAP 3.4).
export async function SiteHeader() {
  const t = await getTranslations('header');
  const session = await getSession();

  return (
    <header className="flex items-center justify-between gap-4 border-b px-6 py-3">
      <Link
        href="/"
        className="text-lg font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {BRAND.name}
      </Link>

      {session ? (
        <UserMenu
          name={`${session.profile.firstName} ${session.profile.lastName}`.trim()}
          username={session.profile.username}
          initials={initialsOf(session.profile.firstName, session.profile.lastName)}
        />
      ) : (
        <nav aria-label={t('accountNav')} className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/giris">{t('signIn')}</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/kayit">{t('signUp')}</Link>
          </Button>
        </nav>
      )}
    </header>
  );
}
