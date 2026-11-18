import Link from 'next/link';

import { SectionRule } from '@/components/shell/section-rule';

interface SectionHeadingProps {
  id: string;
  title: string;
  /** A way on to the whole list, at the end of the heading row. */
  more?: { href: string; label: string };
}

/** A home page section's heading under its cetvel line (DESIGN.md §2.1, §7.2-8). */
export function SectionHeading({ id, title, more }: SectionHeadingProps) {
  return (
    <div className="grid gap-4">
      <SectionRule />
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id={id} className="type-h2">
          {title}
        </h2>
        {more ? (
          <Link href={more.href} className="type-label underline underline-offset-4">
            {more.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
