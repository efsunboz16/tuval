import Link from 'next/link';

import { cn } from '@/lib/utils';

interface LinkTabsProps {
  /** Names the navigation, e.g. "Sıralama". */
  label: string;
  items: { href: string; label: string; current: boolean }[];
  className?: string;
}

/**
 * Tabs whose state lives in the URL (filters): the look of the Tabs component
 * (DESIGN.md §6: payne text and a 3px kadmiyum bar on the current one) as links, so
 * a filtered view can be shared and the back button walks through it.
 */
export function LinkTabs({ label, items, className }: LinkTabsProps) {
  return (
    <nav aria-label={label} className={cn('border-b border-border', className)}>
      <ul className="flex items-end gap-6 overflow-x-auto [scrollbar-width:none]">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.current ? 'page' : undefined}
              scroll={false}
              className="relative -mb-px inline-flex h-11 shrink-0 items-center border-b-[3px] border-transparent px-0.5 type-label whitespace-nowrap text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:text-foreground focus-visible:focus-ring aria-[current=page]:border-kadmiyum aria-[current=page]:text-foreground"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
