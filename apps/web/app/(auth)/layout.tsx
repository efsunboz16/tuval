import { BRAND } from '@tuval/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

// Plain centred column until the design system dresses it (Phase 3).
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-8 px-6 py-12">
      <Link
        href="/"
        className="text-xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {BRAND.name}
      </Link>
      <main className="grid gap-6">{children}</main>
    </div>
  );
}
