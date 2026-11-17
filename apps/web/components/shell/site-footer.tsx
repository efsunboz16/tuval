import { BRAND } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { FOOTER_NAV } from './nav-items';

/**
 * Site footer (DESIGN.md §5.3): about, legal pages and the app. Paper structure:
 * a cetvel rule on top, nothing else decorative. On a wall page it stands on the
 * wall, so the rule gives way to the wall's own border tone.
 */
export async function SiteFooter() {
  const t = await getTranslations('footer');

  return (
    <footer className="mt-auto">
      <div className="mx-auto grid max-w-page gap-6 px-(--page-margin) pt-8 pb-12">
        <div className="grid gap-6 border-t border-cetvel pt-6 on-wall:border-border lg:grid-cols-[1fr_auto] lg:items-start">
          <div className="grid gap-1">
            <Link href="/" className="type-h3 justify-self-start">
              {BRAND.name}
            </Link>
            <p className="type-label-info text-muted-foreground">{t('tagline')}</p>
          </div>
          <nav aria-label={t('label')}>
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              {FOOTER_NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-6 items-center type-label text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {t(item.label)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
