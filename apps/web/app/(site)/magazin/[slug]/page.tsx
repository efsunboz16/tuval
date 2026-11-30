import { POST_COVER_SIZE } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { FeatureToggle } from '@/components/admin/feature-toggle';
import { PostBody } from '@/components/magazine/post-body';
import { PostByline } from '@/components/magazine/post-byline';
import { ReportButton } from '@/components/reports/report-button';
import { ShareButton } from '@/components/share-button';
import { SmoothScroll } from '@/components/shell/smooth-scroll';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { canFeature } from '@/lib/admin';
import { competitionPath } from '@/lib/competition-paths';
import { liveEventPath } from '@/lib/live-event-paths';
import { loadPost } from '@/lib/magazine';
import { MAGAZINE_PATH, postPath, signInPathFor } from '@/lib/paths';
import { getSession } from '@/lib/session';
import { postJsonLd, serializeJsonLd } from '@/lib/structured-data';

type Props = PageProps<'/magazin/[slug]'>;

async function load({ params }: Props) {
  const { slug } = await params;
  return loadPost(decodeURIComponent(slug));
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const post = await load(props);
  if (!post) return {};
  const canonical = postPath(post.slug);
  const description = post.excerpt ?? undefined;
  const authors = post.author ? [`${post.author.firstName} ${post.author.lastName}`] : undefined;
  return {
    title: post.title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      url: canonical,
      title: post.title,
      description,
      publishedTime: post.publishedAt,
      ...(authors ? { authors } : {}),
      ...(post.coverUrl
        ? {
            images: [
              {
                url: post.coverUrl,
                width: POST_COVER_SIZE.width,
                height: POST_COVER_SIZE.height,
                alt: '',
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: post.coverUrl ? 'summary_large_image' : 'summary',
      title: post.title,
      description,
      ...(post.coverUrl ? { images: [post.coverUrl] } : {}),
    },
    // A members-only post is read by members only; it is never indexed.
    ...(post.visibility === 'members' ? { robots: { index: false, follow: false } } : {}),
  };
}

/**
 * A magazine post (DESIGN.md §5.3, ROADMAP 5.5) on paper: one column, the title in
 * Newsreader, the byline under it, the cover full width, then the text with its
 * embedded works. Event posts say when and where.
 */
export default async function PostPage(props: Props) {
  const post = await load(props);
  if (!post) notFound();
  const { slug } = await props.params;
  if (decodeURIComponent(slug) !== post.slug) notFound();

  const t = await getTranslations('postPage');
  const tType = await getTranslations('post.type');
  const format = await getFormatter();
  const session = await getSession();
  const own = session !== null && post.author?.username === session.profile.username;

  return (
    <>
      <SmoothScroll />
      <script
        type="application/ld+json"
        // Built from our own data and escaped for a script element (lib/structured-data.ts).
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(postJsonLd(post)) }}
      />
      <article className="grid gap-10 pt-6 pb-20 lg:gap-14">
        <div className="mx-auto w-full max-w-page px-(--page-margin)">
          <Link href={MAGAZINE_PATH} className="type-label underline-offset-4 hover:underline">
            <span aria-hidden>← </span>
            {t('back')}
          </Link>
        </div>

        <header className="mx-auto grid w-full max-w-[46rem] gap-6 px-(--page-margin) md:px-0">
          <Badge className="w-fit">{tType(post.type)}</Badge>
          <h1 className="type-headline text-balance">{post.title}</h1>
          {post.excerpt ? (
            <p className="type-prose text-pretty text-muted-foreground">{post.excerpt}</p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-4 border-y border-cetvel py-4">
            <PostByline post={post} />
            <div className="flex flex-wrap items-center gap-2">
              {post.competitionSlug ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={competitionPath(post.competitionSlug)}>{t('competition')}</Link>
                </Button>
              ) : null}
              {post.liveEventSlug ? (
                <Button asChild size="sm">
                  <Link href={liveEventPath(post.liveEventSlug)}>{t('liveEvent')}</Link>
                </Button>
              ) : null}
              <ShareButton title={post.title} />
              {canFeature(session) && post.visibility === 'public' ? (
                <FeatureToggle type="post" id={post.id} featured={post.featured} />
              ) : null}
            </div>
          </div>
        </header>

        {post.coverUrl ? (
          <div className="mx-auto w-full max-w-page px-(--page-margin)">
            {/* A cover, not an artwork: cropped to its one shape (CLAUDE.md). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={post.coverUrl}
              alt=""
              width={POST_COVER_SIZE.width}
              height={POST_COVER_SIZE.height}
              fetchPriority="high"
              decoding="async"
              className="aspect-[16/10] w-full bg-muted object-cover"
            />
          </div>
        ) : null}

        {post.event ? (
          <dl
            aria-label={t('event.label')}
            className="mx-auto grid w-full max-w-[42rem] gap-x-8 gap-y-4 px-(--page-margin) sm:grid-cols-2 md:px-0"
          >
            <div className="grid gap-1">
              <dt className="type-meta text-muted-foreground">{t('event.when')}</dt>
              <dd className="type-date">
                {/* Big date as "06.09" (DESIGN.md §3.2), in Istanbul time. */}
                <time dateTime={post.event.startsAt}>
                  {`${format.dateTime(new Date(post.event.startsAt), { day: '2-digit' })}.${format.dateTime(new Date(post.event.startsAt), { month: '2-digit' })}`}
                </time>
              </dd>
              <dd className="type-label-info text-muted-foreground">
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
              <div className="grid content-start gap-1">
                <dt className="type-meta text-muted-foreground">{t('event.where')}</dt>
                <dd className="type-title">{post.event.location}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        <div className="px-(--page-margin)">
          <PostBody contentHtml={post.contentHtml} artworks={post.artworks} />
        </div>
        {own ? null : (
          <div className="mx-auto flex w-full max-w-[46rem] justify-end px-(--page-margin) md:px-0">
            <ReportButton
              targetType="post"
              targetRef={post.slug}
              signInHref={session ? null : signInPathFor(postPath(post.slug))}
            />
          </div>
        )}
      </article>
    </>
  );
}
