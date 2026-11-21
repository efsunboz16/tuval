import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { AddArtworkButton } from '@/components/upload/add-artwork-dialog';
import { PANEL_NAV } from '@/components/shell/nav-items';
import { portfolioPath } from '@/lib/paths';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panel');
  return { title: t('title') };
}

const SECTIONS = PANEL_NAV.filter((item) => !item.exact);

// /panel: where each part of the panel is, and the way to the live page.
export default async function PanelPage() {
  const t = await getTranslations('panel');
  const tNav = await getTranslations('panelNav');
  const { profile } = await requireSession('/panel');

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="type-h2">{t('greeting', { name: profile.firstName })}</h1>
        <AddArtworkButton />
      </div>
      <ul className="grid border-t">
        {SECTIONS.map((item) => (
          <li key={item.href} className="border-b">
            <Link
              href={item.href}
              className="grid gap-1 py-4 underline-offset-4 hover:underline focus-visible:focus-ring"
            >
              <span className="type-label">{tNav(item.label)}</span>
              <span className="text-muted-foreground type-label-info">
                {t(`sections.${item.label}`)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p>
        <Link href={portfolioPath(profile.username)} className="underline underline-offset-4">
          {t('viewPortfolio')}
        </Link>
      </p>
      {/* Inlined at build time (next.config.ts): the page exists exactly when this shows. */}
      {process.env.DEV_WEB_UPLOAD === 'true' ? (
        <p>
          <Link href="/panel/eser-yukle" className="underline underline-offset-4">
            {t('devUpload')}
          </Link>
        </p>
      ) : null}
    </>
  );
}
