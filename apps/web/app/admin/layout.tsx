import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { NavLink } from '@/components/shell/nav-link';
import { SiteHeader } from '@/components/shell/site-header';
import { MAIN_CONTENT_ID, SkipLink } from '@/components/shell/skip-link';
import { Badge } from '@/components/ui/badge';
import {
  ADMIN_AUDIT_PATH,
  ADMIN_CLUBS_PATH,
  ADMIN_FEATURED_PATH,
  ADMIN_PATH,
  ADMIN_REPORTS_PATH,
  ADMIN_USERS_PATH,
  adminHomeFor,
  loadAdminSummary,
} from '@/lib/admin';
import { WELCOME_PATH } from '@/lib/paths';
import { requireSession } from '@/lib/session';

/**
 * The platform panel (ROADMAP 6.9; DESIGN.md §5.3, a working surface like /panel):
 * sections beside the content, no footer. Platform admins see every section; platform
 * editors only "Seçki". Anyone else gets a 404, and the API refuses them regardless.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const me = await requireSession(ADMIN_PATH);
  if (!me.onboarded) redirect(WELCOME_PATH);
  if (!adminHomeFor(me)) notFound();
  const t = await getTranslations('admin');

  const admin = me.user.platformRole === 'admin';
  const summary = admin ? await loadAdminSummary() : null;
  const sections = admin
    ? [
        { href: ADMIN_PATH, label: t('nav.overview'), exact: true, count: 0 },
        {
          href: ADMIN_REPORTS_PATH,
          label: t('nav.reports'),
          exact: false,
          count: summary?.openReports ?? 0,
        },
        {
          href: ADMIN_CLUBS_PATH,
          label: t('nav.clubs'),
          exact: false,
          count: summary?.pendingClubs ?? 0,
        },
        { href: ADMIN_USERS_PATH, label: t('nav.users'), exact: false, count: 0 },
        { href: ADMIN_FEATURED_PATH, label: t('nav.featured'), exact: false, count: 0 },
        { href: ADMIN_AUDIT_PATH, label: t('nav.audit'), exact: false, count: 0 },
      ]
    : [{ href: ADMIN_FEATURED_PATH, label: t('nav.featured'), exact: false, count: 0 }];

  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <SiteHeader />
      <div className="mx-auto grid w-full max-w-page flex-1 grid-cols-[minmax(0,1fr)] content-start gap-8 px-(--page-margin) lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12 lg:py-10">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4 max-lg:pt-6">
          <p className="type-title">{t('title')}</p>
          <nav aria-label={t('nav.label')} className="max-lg:-mx-(--page-margin) max-lg:border-b">
            <ul className="flex gap-6 overflow-x-auto px-(--page-margin) [scrollbar-width:none] lg:flex-col lg:gap-0 lg:px-0">
              {sections.map((item) => (
                <li key={item.href} className="shrink-0">
                  <NavLink
                    href={item.href}
                    exact={item.exact}
                    className="flex h-11 items-center border-transparent type-label whitespace-nowrap text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:text-foreground aria-[current=page]:border-kadmiyum aria-[current=page]:text-foreground max-lg:-mb-px max-lg:border-b-[3px] lg:border-l-[3px] lg:pl-4"
                  >
                    {item.label}
                    {item.count > 0 ? (
                      <Badge variant="strong" className="ml-2">
                        <span aria-hidden>{item.count}</span>
                        <span className="sr-only">{t('nav.waiting', { count: item.count })}</span>
                      </Badge>
                    ) : null}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <main id={MAIN_CONTENT_ID} className="grid max-w-4xl content-start gap-8 pb-12">
          {children}
        </main>
      </div>
    </div>
  );
}
