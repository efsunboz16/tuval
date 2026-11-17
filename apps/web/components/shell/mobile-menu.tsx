'use client';

import { MenuIcon } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

import { MAIN_NAV, SEARCH_PATH } from './nav-items';
import { NavLink } from './nav-link';

const itemClass =
  'flex min-h-12 items-center border-b border-cetvel py-3 type-h3 aria-[current=page]:underline aria-[current=page]:decoration-kadmiyum aria-[current=page]:decoration-[3px] aria-[current=page]:underline-offset-8';

/**
 * Navigation below 1024px: a sheet from the right with the main sections,
 * search and, for visitors, the account actions. Choosing a link closes it.
 */
export function MobileMenu({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations('nav');
  const tHeader = useTranslations('header');

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden">
          <MenuIcon />
          <span className="sr-only">{t('openMenu')}</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="gap-0">
        <SheetHeader>
          <SheetTitle>{t('menuTitle')}</SheetTitle>
          {/* Radix wants a description; the menu needs none beyond its title. */}
          <SheetDescription className="sr-only">{t('label')}</SheetDescription>
        </SheetHeader>
        <nav aria-label={t('label')} className="px-6">
          <ul className="border-t border-cetvel">
            {[...MAIN_NAV, { href: SEARCH_PATH, label: 'search' } as const].map((item) => (
              <li key={item.href}>
                <SheetClose asChild>
                  <NavLink href={item.href} className={itemClass}>
                    {t(item.label)}
                  </NavLink>
                </SheetClose>
              </li>
            ))}
          </ul>
        </nav>
        {signedIn ? null : (
          <div className="mt-auto grid gap-2 p-6">
            <SheetClose asChild>
              <Button asChild>
                <Link href="/kayit">{tHeader('signUp')}</Link>
              </Button>
            </SheetClose>
            <SheetClose asChild>
              <Button asChild variant="outline">
                <Link href="/giris">{tHeader('signIn')}</Link>
              </Button>
            </SheetClose>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
