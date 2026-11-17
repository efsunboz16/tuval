import type { ReactNode } from 'react';

import { SiteFooter } from '@/components/shell/site-footer';
import { SiteHeader } from '@/components/shell/site-header';
import { MAIN_CONTENT_ID, SkipLink } from '@/components/shell/skip-link';

// Public pages: header, the page, footer (ARCHITECTURE.md §4, DESIGN.md §5.3).
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <SiteHeader />
      <main id={MAIN_CONTENT_ID} className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
