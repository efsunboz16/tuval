import { POST_COVER_SIZE } from '@tuval/shared';
import { ArrowLeftIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { PostBody } from '@/components/magazine/post-body';
import { Badge } from '@/components/ui/badge';
import { clubPostEditPath } from '@/lib/club-paths';
import { loadManagedPost } from '@/lib/club-posts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.postPreview');
  return { title: t('title'), robots: { index: false, follow: false } };
}

/**
 * The post as readers will see it (ROADMAP 6.5), from its last save: the HTML the server
 * rendered and sanitised, in the magazine's reading column, with its embedded works.
 */
export default async function ClubPostPreviewPage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/paylasimlar/[id]/onizleme'>) {
  const { slug, id } = await params;
  const post = await loadManagedPost(id);
  if (!post || post.club.slug !== slug) notFound();
  const t = await getTranslations('clubs.postPreview');
  const tType = await getTranslations('post.type');
  const tStatus = await getTranslations('clubs.managePosts.status');
  const format = await getFormatter();

  return (
    <article data-slot="post-preview" className="grid gap-8">
      <div className="grid gap-4">
        <Link
          href={clubPostEditPath(slug, post.id)}
          className="inline-flex w-fit items-center gap-2 type-label-info text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('back')}
        </Link>
        <p role="note" className="rounded-control border border-foreground px-4 py-3 type-body">
          {t('notice', { status: tStatus(post.status) })}
        </p>
      </div>

      <header className="grid gap-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="w-fit">{tType(post.type)}</Badge>
          {post.visibility === 'members' ? (
            <span className="type-meta text-muted-foreground">{t('membersOnly')}</span>
          ) : null}
        </div>
        <h1 className="type-headline text-balance">{post.title}</h1>
        {post.excerpt ? (
          <p className="type-prose text-pretty text-muted-foreground">{post.excerpt}</p>
        ) : null}
        <p className="border-y border-cetvel py-4 type-label-info text-muted-foreground">
          {post.club.name}
          {post.author ? ` · ${post.author.firstName} ${post.author.lastName}` : null}
        </p>
      </header>

      {post.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a cover, cropped to its one shape
        <img
          src={post.coverUrl}
          alt=""
          width={POST_COVER_SIZE.width}
          height={POST_COVER_SIZE.height}
          className="aspect-[16/10] w-full bg-muted object-cover"
        />
      ) : null}

      {post.event ? (
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          <div className="grid gap-1">
            <dt className="type-meta text-muted-foreground">{t('when')}</dt>
            <dd className="type-title">
              {format.dateTime(new Date(post.event.startsAt), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </dd>
          </div>
          {post.event.location ? (
            <div className="grid gap-1">
              <dt className="type-meta text-muted-foreground">{t('where')}</dt>
              <dd className="type-title">{post.event.location}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {post.contentHtml ? (
        <PostBody contentHtml={post.contentHtml} artworks={post.artworks} />
      ) : (
        <p className="type-body text-muted-foreground">{t('empty')}</p>
      )}
    </article>
  );
}
