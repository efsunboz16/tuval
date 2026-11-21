import { BRAND } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Button } from '@/components/ui/button';
import { initialsOf } from '@/lib/initials';
import { getSession } from '@/lib/session';

import { MobileMenu } from './mobile-menu';
import { AddArtworkButton } from '@/components/upload/add-artwork-dialog';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { QuickSearch } from '@/components/search/quick-search';

import { MAIN_NAV } from './nav-items';
import { NavLink } from './nav-link';
import { UserMenu } from './user-menu';
import { adminHomeFor } from '@/lib/admin';

/**
 * Site header (DESIGN.md §5.3): logo, the main sections, search and the account.
 * Quiet chrome: no fill of its own, so on a wall page it stands on the wall; on
 * paper a light rule separates it from the page. Not sticky, so it never covers
 * an artwork. Below 1024px the sections move into <MobileMenu>.
 */
export async function SiteHeader() {
  const t = await getTranslations('nav');
  const tHeader = await getTranslations('header');
  const session = await getSession();

  return (
    <header className="border-b border-border on-wall:border-transparent">
      <div className="mx-auto flex h-16 max-w-page items-center gap-8 px-(--page-margin)">
        <Link href="/" className="type-h3 shrink-0">
          {BRAND.name}
        </Link>

        <nav aria-label={t('label')} className="hidden h-full lg:block">
          <ul className="flex h-full gap-6">
            {MAIN_NAV.map((item) => (
              <li key={item.href} className="flex">
                {/* The bar sits on the header's bottom edge, like the active tab (§6). */}
                <NavLink
                  href={item.href}
                  className="flex items-center border-y-[3px] border-transparent type-label text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:text-foreground aria-[current=page]:border-b-kadmiyum aria-[current=page]:text-foreground"
                >
                  {t(item.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <QuickSearch label={t('search')} />

          {session ? <AddArtworkButton variant="ghost" compact /> : null}

          {session ? <NotificationBell unread={session.unreadNotifications} /> : null}

          {session ? (
            <UserMenu
              name={`${session.profile.firstName} ${session.profile.lastName}`.trim()}
              username={session.profile.username}
              initials={initialsOf(session.profile.firstName, session.profile.lastName)}
              avatarUrl={session.profile.avatarUrl}
              adminHref={adminHomeFor(session)}
            />
          ) : (
            <div aria-label={tHeader('accountNav')} role="group" className="hidden gap-2 lg:flex">
              <Button asChild variant="ghost">
                <Link href="/giris">{tHeader('signIn')}</Link>
              </Button>
              <Button asChild>
                <Link href="/kayit">{tHeader('signUp')}</Link>
              </Button>
            </div>
          )}

          <MobileMenu signedIn={Boolean(session)} />
        </div>
      </div>
    </header>
  );
}
