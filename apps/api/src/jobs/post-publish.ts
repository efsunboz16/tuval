import { publishScheduledPosts } from '../modules/posts/write';
import type { JobHandler } from './context';

/** Every minute. */
export const SCHEDULED_SWEEP_CRON = '* * * * *';

/**
 * `post.publish`: a scheduled post's time has come (ARCHITECTURE.md §8.5). A post taken
 * back, rescheduled later or deleted meanwhile is left alone; the job for its new time
 * does it.
 */
export const publishScheduledPost: JobHandler<'post.publish'> = async (deps, data) => {
  const now = deps.now?.() ?? new Date();
  const published = await publishScheduledPosts(
    deps.db,
    deps.revalidator,
    deps.logger,
    now,
    data.postId,
  );
  if (published.length > 0) deps.logger.info({ postId: data.postId }, 'post.publish');
};

/** `posts.sweep-scheduled`: the safety net, for `post.publish` jobs that were lost. */
export const sweepScheduledPosts: JobHandler<'posts.sweep-scheduled'> = async (deps) => {
  const now = deps.now?.() ?? new Date();
  const published = await publishScheduledPosts(deps.db, deps.revalidator, deps.logger, now);
  if (published.length > 0) {
    deps.logger.info({ postIds: published.map((post) => post.id) }, 'posts.sweep-scheduled');
  }
};
