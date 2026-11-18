import { POST_COVER_SIZE, type PostSummary } from '@tuval/shared';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Badge } from '@/components/ui/badge';
import { postPath } from '@/lib/paths';

/** Date and type of a post: the type badge sits beside the date, never over the title (§3.2). */
async function PostMeta({ post }: { post: PostSummary }) {
  const format = await getFormatter();
  const t = await getTranslations('post.type');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <time dateTime={post.publishedAt} className="type-meta text-muted-foreground">
        {format.dateTime(new Date(post.publishedAt), { day: 'numeric', month: 'short' })}
      </time>
      <Badge>{t(post.type)}</Badge>
      {post.club ? (
        <span className="type-label-info text-muted-foreground">{post.club.name}</span>
      ) : null}
    </div>
  );
}

/**
 * The magazine's lead story (DESIGN.md §5.3): a wide cover and the title in Newsreader.
 * A cover is cropped to one shape; it is not an artwork.
 */
export function PostHeadline({ post }: { post: PostSummary }) {
  return (
    <article className="grid content-start gap-4">
      {post.coverUrl ? (
        // A cover, not an artwork: a plain image at its fixed shape, no artwork pipeline.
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
      <PostMeta post={post} />
      <h3 className="type-headline">
        <Link href={postPath(post.slug)} className="hover:underline hover:underline-offset-8">
          {post.title}
        </Link>
      </h3>
      {post.excerpt ? (
        <p className="line-clamp-3 type-prose text-muted-foreground">{post.excerpt}</p>
      ) : null}
    </article>
  );
}

/** Posts as ruled rows: date and type, then the title (DESIGN.md §5.3, FYLLA reference). */
export function PostRows({ posts }: { posts: PostSummary[] }) {
  return (
    <ol className="grid content-start">
      {posts.map((post) => (
        <li key={post.id} className="grid gap-2 border-t border-cetvel py-4 last:border-b">
          <PostMeta post={post} />
          <h3 className="type-title">
            <Link href={postPath(post.slug)} className="hover:underline hover:underline-offset-4">
              {post.title}
            </Link>
          </h3>
        </li>
      ))}
    </ol>
  );
}
