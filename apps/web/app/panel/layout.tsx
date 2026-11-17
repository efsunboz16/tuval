import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { SiteHeader } from '@/components/site-header';
import { WELCOME_PATH } from '@/lib/paths';
import { requireSession } from '@/lib/session';

// Everything under /panel needs a session. proxy.ts already turned away requests
// without a cookie; this is the check that actually asks the API.
export default async function PanelLayout({ children }: { children: ReactNode }) {
  const me = await requireSession('/panel');
  // The welcome step comes first; for Google sign-ups it also collects the consents.
  if (!me.onboarded) redirect(WELCOME_PATH);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-3xl gap-6 px-6 py-10">{children}</main>
    </>
  );
}
