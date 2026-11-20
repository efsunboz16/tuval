import type { ManagedPostSummary } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { NewPostForm } from '@/components/posts/new-post-form';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { clubPostEditPath } from '@/lib/club-paths';
import { loadManagedPosts } from '@/lib/club-posts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.managePosts');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The club's posts for their writers (ROADMAP 6.5): start one, then every post in every
 * state, last changed first, each opening its editor. The layout checked the role; the
 * API checks again.
 */
export default async function ClubPostsManagePage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/paylasimlar'>) {
  const { slug } = await params;
  const posts = await loadManagedPosts(slug);
  if (!posts) notFound();
  const t = await getTranslations('clubs.managePosts');

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>

      <section aria-labelledby="post-new" className="grid gap-6">
        <h2 id="post-new" className="type-h4">
          {t('create')}
        </h2>
        <NewPostForm slug={slug} />
      </section>

      <section aria-labelledby="post-list" className="grid gap-6 border-t border-cetvel pt-8">
        <h2 id="post-list" className="type-h4">
          {t('list.title')}
        </h2>
        {posts.items.length === 0 ? (
          <EmptyState>{t('list.empty')}</EmptyState>
        ) : (
          <ul data-slot="managed-posts" className="grid border-t border-cetvel">
            {posts.items.map((post) => (
              <li key={post.id} className="border-b border-cetvel py-5">
                <PostRow slug={slug} post={post} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function PostRow({ slug, post }: { slug: string; post: ManagedPostSummary }) {
  const t = await getTranslations('clubs.managePosts');
  const tType = await getTranslations('post.type');
  const format = await getFormatter();
  const date = (value: string) =>
    format.dateTime(new Date(value), {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });

  const when =
    post.status === 'scheduled' && post.publishAt
      ? t('list.publishAt', { date: date(post.publishAt) })
      : post.status === 'published' && post.publishedAt
        ? t('list.publishedAt', { date: date(post.publishedAt) })
        : t('list.updated', { date: date(post.updatedAt) });

  return (
    <article
      data-slot="managed-post"
      data-status={post.status}
      className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6"
    >
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={post.status === 'published' ? 'strong' : 'outline'}>
            {t(`status.${post.status}`)}
          </Badge>
          <span className="type-meta text-muted-foreground">{tType(post.type)}</span>
          {post.visibility === 'members' ? (
            <span className="type-meta text-muted-foreground">{t('list.membersOnly')}</span>
          ) : null}
          {post.pinnedUntil ? (
            <span className="type-meta text-muted-foreground">{t('list.pinned')}</span>
          ) : null}
        </div>
        <h3 className="type-title text-balance">
          <Link
            href={clubPostEditPath(slug, post.id)}
            className="underline-offset-4 hover:underline"
          >
            {post.title}
          </Link>
        </h3>
        <p className="type-label-info text-muted-foreground">
          {post.author ? `${post.author.firstName} ${post.author.lastName} · ` : null}
          {when}
        </p>
      </div>
      <Link
        href={clubPostEditPath(slug, post.id)}
        className="type-label underline-offset-4 hover:underline"
        aria-label={t('list.editName', { title: post.title })}
      >
        {t('list.edit')}
      </Link>
    </article>
  );
}
