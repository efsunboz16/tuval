import { REPORT_STATUSES, type AdminReport, type ReportStatus } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { ReportActions } from '@/components/admin/admin-actions';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { LinkTabs } from '@/components/ui/link-tabs';
import { ADMIN_REPORTS_PATH, loadAdminReports, oneParam, targetHref } from '@/lib/admin';
import { portfolioPath } from '@/lib/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.reports');
  return { title: t('title'), robots: { index: false } };
}

const isStatus = (value: string | undefined): value is ReportStatus =>
  REPORT_STATUSES.some((status) => status === value);

/**
 * The report queue (ROADMAP 6.9): open reports oldest first, each with its target as it
 * is now and the steps it allows; answered ones under their own tabs, newest first.
 */
export default async function AdminReportsPage({ searchParams }: PageProps<'/admin/sikayetler'>) {
  const params = await searchParams;
  const requested = oneParam(params.durum);
  const status: ReportStatus = isStatus(requested) ? requested : 'open';
  const cursor = oneParam(params.devam) ?? null;
  const page = await loadAdminReports(status, cursor);
  if (!page) notFound();
  const t = await getTranslations('admin.reports');
  const base = (value: ReportStatus) =>
    value === 'open' ? ADMIN_REPORTS_PATH : `${ADMIN_REPORTS_PATH}?durum=${value}`;

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>
      <LinkTabs
        label={t('tabs')}
        items={REPORT_STATUSES.map((value) => ({
          href: base(value),
          label: t(`status.${value}`),
          current: value === status,
        }))}
      />
      {page.items.length === 0 ? (
        <EmptyState>{t(`empty.${status}`)}</EmptyState>
      ) : (
        <ul data-slot="reports" className="grid gap-4">
          {page.items.map((report) => (
            <li key={report.id}>
              <ReportCard report={report} />
            </li>
          ))}
        </ul>
      )}
      <nav className="flex flex-wrap gap-6 type-label">
        {cursor ? (
          <Link href={base(status)} className="underline underline-offset-4">
            {t('first')}
          </Link>
        ) : null}
        {page.nextCursor ? (
          <Link
            href={`${base(status)}${status === 'open' ? '?' : '&'}devam=${page.nextCursor}`}
            className="underline underline-offset-4"
          >
            {t('more')}
          </Link>
        ) : null}
      </nav>
    </>
  );
}

async function ReportCard({ report }: { report: AdminReport }) {
  const t = await getTranslations('admin.reports');
  const format = await getFormatter();
  const { target } = report;
  const href = targetHref(target);
  const owner = target.owner;
  const suspendable = owner && owner.status === 'active' && owner.platformRole !== 'admin';

  return (
    <article
      data-slot="report"
      data-status={report.status}
      className="grid gap-4 rounded-control border border-cetvel p-5"
    >
      <header className="flex flex-wrap items-center gap-2">
        <Badge variant="strong">{t(`reasons.${report.reason}`)}</Badge>
        <Badge variant="outline">{t(`targets.${target.type}`)}</Badge>
        {target.removed ? <Badge>{t('removed')}</Badge> : null}
        {owner?.status === 'suspended' ? <Badge>{t('ownerSuspended')}</Badge> : null}
        {target.clubStatus === 'suspended' ? <Badge>{t('clubSuspended')}</Badge> : null}
        <time dateTime={report.createdAt} className="ml-auto type-meta text-muted-foreground">
          {format.dateTime(new Date(report.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}
        </time>
      </header>
      <div className="grid gap-1">
        <h2 className="type-title text-balance">
          {href ? (
            <Link href={href} className="underline-offset-4 hover:underline">
              {target.title ?? t('gone')}
            </Link>
          ) : (
            (target.title ?? t('gone'))
          )}
        </h2>
        {owner && target.type !== 'user' ? (
          <p className="type-label-info text-muted-foreground">
            {t(target.type === 'club' ? 'clubOwner' : 'owner')}{' '}
            <Link href={portfolioPath(owner.username)} className="underline underline-offset-4">
              {owner.name}
            </Link>
          </p>
        ) : null}
      </div>
      <dl className="grid gap-2 type-body sm:grid-cols-[10rem_minmax(0,1fr)]">
        <dt className="type-label text-muted-foreground">{t('reporter')}</dt>
        <dd>
          {report.reporter ? (
            <Link
              href={portfolioPath(report.reporter.username)}
              className="underline underline-offset-4"
            >
              {report.reporter.name}
            </Link>
          ) : (
            t('reporterGone')
          )}
        </dd>
        {report.note ? (
          <>
            <dt className="type-label text-muted-foreground">{t('note')}</dt>
            <dd className="whitespace-pre-line">{report.note}</dd>
          </>
        ) : null}
        {report.status !== 'open' ? (
          <>
            <dt className="type-label text-muted-foreground">{t('answer')}</dt>
            <dd>
              {t(`status.${report.status}`)}
              {report.resolvedAt
                ? ` · ${format.dateTime(new Date(report.resolvedAt), { dateStyle: 'medium' })}`
                : null}
              {report.resolution ? (
                <span className="block whitespace-pre-line text-muted-foreground">
                  {report.resolution}
                </span>
              ) : null}
            </dd>
          </>
        ) : null}
      </dl>
      {report.status === 'open' ? (
        <ReportActions
          reportId={report.id}
          target={{
            type: target.type,
            id: target.id,
            removed: target.removed,
            suspendUserId: suspendable && target.type !== 'club' ? owner.userId : null,
            suspendClubId:
              target.type === 'club' && target.clubStatus === 'active' && !target.removed
                ? target.id
                : null,
          }}
        />
      ) : null}
    </article>
  );
}
