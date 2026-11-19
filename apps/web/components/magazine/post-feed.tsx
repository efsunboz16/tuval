import { BRAND, POST_COVER_SIZE, type PostSummary } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { postPath } from '@/lib/paths';

import { PostMeta } from './post-meta';

/**
 * The magazine's list (DESIGN.md §5.3, Numéro reference): ruled rows of date, cover and
 * title with a two-line excerpt and where it comes from. On phones the date and title
 * come first and the cover below. Pages loaded later stack as further lists, so each
 * row draws only its bottom rule (the list's top rule is the container's).
 */
export async function PostFeed({ posts }: { posts: PostSummary[] }) {
  const t = await getTranslations('magazine');
  const tPost = await getTranslations('postPage');

  return (
    <ol className="grid">
      {posts.map((post) => (
        <li
          key={post.id}
          className="grid gap-4 border-b border-cetvel py-6 md:grid-cols-[9rem_minmax(0,16rem)_minmax(0,1fr)] md:gap-8 lg:py-8"
        >
          <PostMeta post={post} stacked />
          <div className="order-last md:order-none">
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
          </div>
          <div className="grid content-start gap-2">
            <h2 className="type-title text-balance">
              <Link href={postPath(post.slug)} className="hover:underline hover:underline-offset-4">
                {post.title}
              </Link>
            </h2>
            {post.excerpt ? (
              <p className="line-clamp-2 type-body text-muted-foreground">{post.excerpt}</p>
            ) : null}
            <p className="type-label-info text-muted-foreground">
              {post.club?.name ?? tPost('editorial', { brand: BRAND.name })}
              {' · '}
              {/* The title is the link; this one repeats it for the eye only. */}
              <Link
                href={postPath(post.slug)}
                tabIndex={-1}
                aria-hidden
                className="type-label text-foreground underline underline-offset-4"
              >
                {t('read')}
              </Link>
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
