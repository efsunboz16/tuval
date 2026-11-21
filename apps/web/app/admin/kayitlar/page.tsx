import { AUDIT_TARGET_TYPES, type AuditLog } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { EmptyState } from '@/components/ui/empty-state';
import { LinkTabs } from '@/components/ui/link-tabs';
import { ADMIN_AUDIT_PATH, loadAuditLogs, oneParam, targetHref } from '@/lib/admin';
import { portfolioPath } from '@/lib/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.audit');
  return { title: t('title'), robots: { index: false } };
}

type TargetType = (typeof AUDIT_TARGET_TYPES)[number];
const isType = (value: string | undefined): value is TargetType =>
  AUDIT_TARGET_TYPES.some((type) => type === value);

/** Known actions get a sentence; anything newer shows its code. */
const KNOWN_ACTIONS = new Set([
  'club.member.joined',
  'club.member.role_changed',
  'club.member.removed',
  'club.member.banned',
  'club.member.unbanned',
  'club.join_request.approved',
  'club.join_request.rejected',
  'club.approved',
  'club.verified',
  'club.unverified',
  'club.suspended',
  'club.unsuspended',
  'user.suspended',
  'user.unsuspended',
  'user.role_changed',
  'artwork.removed',
  'post.removed',
  'artwork.featured',
  'artwork.unfeatured',
  'post.featured',
  'post.unfeatured',
  'report.resolved',
  'report.rejected',
]);

const linkable = (type: string): type is 'post' | 'user' | 'club' =>
  type === 'post' || type === 'user' || type === 'club';

/** next-intl keys cannot hold dots: `club.member.joined` → `club_member_joined`. */
const keyOf = (action: string) => action.replaceAll('.', '_');

/** Who did what to whom (ROADMAP 6.9): the audit log, newest first, by target type. */
export default async function AdminAuditPage({ searchParams }: PageProps<'/admin/kayitlar'>) {
  const params = await searchParams;
  const requested = oneParam(params.tur);
  const type = isType(requested) ? requested : undefined;
  const cursor = oneParam(params.devam) ?? null;
  const page = await loadAuditLogs(type, cursor);
  if (!page) notFound();
  const t = await getTranslations('admin.audit');
  const base = (value: TargetType | undefined) =>
    value ? `${ADMIN_AUDIT_PATH}?tur=${value}` : ADMIN_AUDIT_PATH;

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>
      <LinkTabs
        label={t('tabs')}
        items={[undefined, ...AUDIT_TARGET_TYPES].map((value) => ({
          href: base(value),
          label: value ? t(`types.${value}`) : t('all'),
          current: value === type,
        }))}
      />
      {page.items.length === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <ol data-slot="audit-logs" className="grid border-t border-cetvel">
          {page.items.map((log) => (
            <li key={log.id} className="border-b border-cetvel py-3">
              <AuditLine log={log} />
            </li>
          ))}
        </ol>
      )}
      <nav className="flex flex-wrap gap-6 type-label">
        {cursor ? (
          <Link href={base(type)} className="underline underline-offset-4">
            {t('first')}
          </Link>
        ) : null}
        {page.nextCursor ? (
          <Link
            href={`${base(type)}${type ? '&' : '?'}devam=${page.nextCursor}`}
            className="underline underline-offset-4"
          >
            {t('more')}
          </Link>
        ) : null}
      </nav>
    </>
  );
}

async function AuditLine({ log }: { log: AuditLog }) {
  const t = await getTranslations('admin.audit');
  const format = await getFormatter();
  // A work's address needs its artist's username, which the log does not carry.
  const href = linkable(log.targetType)
    ? targetHref({ type: log.targetType, slug: log.targetSlug, removed: false })
    : null;
  const target = log.targetTitle ?? t('gone');

  return (
    <article data-slot="audit-log" data-action={log.action} className="grid gap-1">
      <p className="type-body">
        <span className="font-medium">
          {log.actor ? (
            <Link
              href={portfolioPath(log.actor.username)}
              className="underline-offset-4 hover:underline"
            >
              {log.actor.name}
            </Link>
          ) : (
            t('system')
          )}
        </span>{' '}
        {KNOWN_ACTIONS.has(log.action)
          ? t(`actions.${keyOf(log.action)}` as 'actions.club_approved')
          : log.action}
        {log.targetType !== 'report' ? (
          <>
            {': '}
            {href ? (
              <Link href={href} className="underline underline-offset-4">
                {target}
              </Link>
            ) : (
              target
            )}
          </>
        ) : null}
      </p>
      <time dateTime={log.createdAt} className="type-meta text-muted-foreground">
        {format.dateTime(new Date(log.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}
      </time>
    </article>
  );
}
