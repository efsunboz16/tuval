import type { PostSummary } from '@tuval/shared';
import { getFormatter, getTranslations } from 'next-intl/server';

import { Badge } from '@/components/ui/badge';

/**
 * Date and type of a post: the type badge sits beside the date, never over the title
 * (§3.2). `stacked`: one under the other, in the magazine's narrow date column; the club
 * is then named elsewhere in the row.
 */
export async function PostMeta({
  post,
  stacked = false,
}: {
  post: PostSummary;
  stacked?: boolean;
}) {
  const format = await getFormatter();
  const t = await getTranslations('post.type');
  return (
    <div
      className={
        stacked
          ? 'flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-col md:items-start'
          : 'flex flex-wrap items-center gap-x-3 gap-y-1'
      }
    >
      <time dateTime={post.publishedAt} className="type-meta text-muted-foreground">
        {format.dateTime(new Date(post.publishedAt), { day: 'numeric', month: 'short' })}
      </time>
      <Badge>{t(post.type)}</Badge>
      {post.club && !stacked ? (
        <span className="type-label-info text-muted-foreground">{post.club.name}</span>
      ) : null}
    </div>
  );
}
