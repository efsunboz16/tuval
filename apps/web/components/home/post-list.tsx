import { POST_COVER_SIZE, type PostSummary } from '@tuval/shared';
import Link from 'next/link';

import { PostMeta } from '@/components/magazine/post-meta';
import { postPath } from '@/lib/paths';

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
