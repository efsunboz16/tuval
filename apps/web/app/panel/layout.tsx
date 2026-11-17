import type { ReactNode } from 'react';

import { SiteHeader } from '@/components/site-header';
import { requireSession } from '@/lib/session';

// Everything under /panel needs a session. proxy.ts already turned away requests
// without a cookie; this is the check that actually asks the API.
export default async function PanelLayout({ children }: { children: ReactNode }) {
  await requireSession('/panel');

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-3xl gap-6 px-6 py-10">{children}</main>
    </>
  );
}
