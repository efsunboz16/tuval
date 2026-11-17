'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';

import { isCurrentPath } from './nav-items';

type NavLinkProps = Omit<ComponentProps<typeof Link>, 'href'> & {
  href: string;
  /** Current only on this exact path, not on the pages below it. */
  exact?: boolean;
};

/**
 * A navigation link that knows when it is the current page: it sets
 * `aria-current="page"`, which the styles key off (`aria-[current=page]:`).
 */
export function NavLink({ href, exact = false, ...props }: NavLinkProps) {
  const pathname = usePathname();
  const current = isCurrentPath(pathname, href, exact);

  return <Link href={href} aria-current={current ? 'page' : undefined} {...props} />;
}
