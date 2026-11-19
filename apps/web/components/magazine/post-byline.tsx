import { BRAND, type PostDetail } from '@tuval/shared';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';

import { portfolioPath } from '@/lib/paths';

/**
 * Under a post's title (DESIGN.md §5.3): who it comes from and when. A club post shows
 * the club's logo and name; a platform editorial names the editor who wrote it.
 */
export async function PostByline({ post }: { post: PostDetail }) {
  const t = await getTranslations('postPage');
  const format = await getFormatter();
  const date = (
    <time dateTime={post.publishedAt} className="type-meta text-muted-foreground">
      {format.dateTime(new Date(post.publishedAt), {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })}
    </time>
  );

  return (
    <div data-slot="post-byline" className="flex items-center gap-3">
      {post.club?.logoUrl ? (
        // A club logo, cropped square like an avatar (CLAUDE.md: crop only avatars, covers).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.club.logoUrl}
          alt=""
          width={40}
          height={40}
          className="size-10 shrink-0 bg-muted object-cover"
        />
      ) : null}
      <div className="grid gap-0.5">
        {post.club ? (
          <span className="type-label">{post.club.name}</span>
        ) : (
          <span className="type-label">
            {t('editor', { brand: BRAND.name })}
            {post.author ? (
              <>
                {' · '}
                <Link
                  href={portfolioPath(post.author.username)}
                  className="underline-offset-4 hover:underline"
                >
                  {`${post.author.firstName} ${post.author.lastName}`.trim()}
                </Link>
              </>
            ) : null}
          </span>
        )}
        {date}
      </div>
    </div>
  );
}
