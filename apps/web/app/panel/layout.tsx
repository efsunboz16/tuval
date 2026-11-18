import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { PanelNav } from '@/components/shell/panel-nav';
import { SiteHeader } from '@/components/shell/site-header';
import { MAIN_CONTENT_ID, SkipLink } from '@/components/shell/skip-link';
import { WELCOME_PATH } from '@/lib/paths';
import { requireSession } from '@/lib/session';

// Everything under /panel needs a session. proxy.ts already turned away requests
// without a cookie; this is the check that actually asks the API.
// A working surface: paper, section menu beside the content, no footer, no Lenis.
export default async function PanelLayout({ children }: { children: ReactNode }) {
  const me = await requireSession('/panel');
  // The welcome step comes first; for Google sign-ups it also collects the consents.
  if (!me.onboarded) redirect(WELCOME_PATH);
  const t = await getTranslations('panel');
  const format = await getFormatter();

  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <SiteHeader />
      {/* minmax(0, …): the scrolling section row must not widen the column on phones. */}
      <div className="mx-auto grid w-full max-w-page flex-1 grid-cols-[minmax(0,1fr)] content-start gap-8 px-(--page-margin) lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12 lg:py-10">
        <PanelNav />
        <main id={MAIN_CONTENT_ID} className="grid max-w-3xl content-start gap-6 pb-12">
          {/* While a deletion is pending nothing can be saved; say why, and where to undo it. */}
          {me.user.status === 'pending_deletion' && me.user.deletesAt ? (
            <p role="status" className="rounded-control border border-foreground px-4 py-3">
              {t.rich('pendingDeletion', {
                date: format.dateTime(new Date(me.user.deletesAt), { dateStyle: 'long' }),
                link: (chunks) => (
                  <Link href="/panel/hesap" className="underline underline-offset-4">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
