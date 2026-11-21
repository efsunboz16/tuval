import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import {
  ADMIN_CLUBS_PATH,
  ADMIN_FEATURED_PATH,
  ADMIN_REPORTS_PATH,
  loadAdminSummary,
} from '@/lib/admin';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin');
  return { title: t('title'), robots: { index: false } };
}

/** What waits: open reports, clubs awaiting approval. Platform editors go to the seçki. */
export default async function AdminOverviewPage() {
  const summary = await loadAdminSummary();
  if (!summary) redirect(ADMIN_FEATURED_PATH);
  const t = await getTranslations('admin.overview');

  const tiles = [
    { href: ADMIN_REPORTS_PATH, count: summary.openReports, label: t('openReports') },
    {
      href: `${ADMIN_CLUBS_PATH}?durum=pending`,
      count: summary.pendingClubs,
      label: t('pendingClubs'),
    },
  ];

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {tiles.map((tile) => (
          <li key={tile.href}>
            <Link
              href={tile.href}
              data-slot="admin-tile"
              className="grid gap-1 rounded-control border border-cetvel p-5 transition-colors duration-(--duration-quick) ease-standard hover:border-foreground"
            >
              <span className="type-h2 tabular-nums">{tile.count}</span>
              <span className="type-label text-muted-foreground">{tile.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
