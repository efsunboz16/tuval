import { POST_COVER_SIZE, type ClubPostsPage, type PostSummary } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { PostMeta } from '@/components/magazine/post-meta';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { clubTabHref } from '@/lib/clubs';
import { postPath } from '@/lib/paths';
import { cn } from '@/lib/utils';

/** The latest two lead the first page, larger (DESIGN.md §5.3, FYLLA reference). */
const LEAD = 2;

async function PostCard({ post, lead }: { post: PostSummary; lead: boolean }) {
  const t = await getTranslations('clubs.page');
  return (
    <article className="relative grid content-start gap-3 has-[a:focus-visible]:focus-ring">
      {post.coverUrl ? (
        // A cover, not an artwork: a plain image at its fixed shape (CLAUDE.md).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.coverUrl}
          alt=""
          width={POST_COVER_SIZE.width}
          height={POST_COVER_SIZE.height}
          loading="lazy"
          decoding="async"
          className="aspect-[16/10] w-full bg-muted object-cover"
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <PostMeta post={{ ...post, club: null }} />
        {post.visibility === 'members' ? <Badge variant="outline">{t('membersOnly')}</Badge> : null}
      </div>
      <h3 className={cn('text-balance', lead ? 'type-h3' : 'type-title')}>
        <Link
          href={postPath(post.slug)}
          className="after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:shadow-none"
        >
          {post.title}
        </Link>
      </h3>
      {lead && post.excerpt ? (
        <p className="line-clamp-3 type-body text-muted-foreground">{post.excerpt}</p>
      ) : null}
    </article>
  );
}

/** A row of cards with vertical cetvel lines between the columns. */
function Row({ children, columns }: { children: React.ReactNode; columns: 2 | 3 }) {
  return (
    <ul
      className={cn(
        'grid gap-y-8 border-b border-cetvel py-8 md:gap-x-0',
        columns === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3',
        // The rule between columns sits in the gutter; on phones the cards stack.
        '[&>li]:md:px-6 [&>li:first-child]:md:pl-0 [&>li:last-child]:md:pr-0 [&>li+li]:md:border-l [&>li+li]:md:border-cetvel',
      )}
    >
      {children}
    </ul>
  );
}

/**
 * A club's posts tab: a ruled grid, the newest two large on the first page, then rows of
 * three; "previous / next" between pages, no endless scroll (DESIGN.md §5.3).
 */
export async function ClubPosts({ slug, page }: { slug: string; page: ClubPostsPage }) {
  const t = await getTranslations('clubs.page');
  if (page.items.length === 0) return <EmptyState>{t('postsEmpty')}</EmptyState>;

  const leadCount = page.page === 1 ? LEAD : 0;
  const lead = page.items.slice(0, leadCount);
  const rest = page.items.slice(leadCount);
  const rows: PostSummary[][] = [];
  for (let index = 0; index < rest.length; index += 3) rows.push(rest.slice(index, index + 3));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      {lead.length > 0 ? (
        <Row columns={2}>
          {lead.map((post) => (
            <li key={post.id}>
              <PostCard post={post} lead />
            </li>
          ))}
        </Row>
      ) : null}
      {rows.map((row) => (
        <Row key={row[0]?.id} columns={3}>
          {row.map((post) => (
            <li key={post.id}>
              <PostCard post={post} lead={false} />
            </li>
          ))}
        </Row>
      ))}

      {page.pageCount > 1 ? (
        <nav
          aria-label={t('pagination')}
          className="flex items-center justify-between gap-4 py-6 type-label"
        >
          {page.page > 1 ? (
            <Link
              href={clubTabHref(slug, 'paylasimlar', page.page - 1)}
              rel="prev"
              scroll={false}
              className="underline underline-offset-4"
            >
              {t('previous')}
            </Link>
          ) : (
            <span />
          )}
          <span className="type-meta text-muted-foreground">
            {t('pageOf', { page: page.page, count: page.pageCount })}
          </span>
          {page.page < page.pageCount ? (
            <Link
              href={clubTabHref(slug, 'paylasimlar', page.page + 1)}
              rel="next"
              scroll={false}
              className="underline underline-offset-4"
            >
              {t('next')}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
