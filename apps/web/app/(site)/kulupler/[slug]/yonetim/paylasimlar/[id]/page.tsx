import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { PostEditor } from '@/components/posts/post-editor';
import { loadManagedPost } from '@/lib/club-posts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.postEditor');
  return { title: t('title'), robots: { index: false } };
}

/** A post's editor (ROADMAP 6.5): the club's writers only; the API checks every save. */
export default async function ClubPostEditPage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/paylasimlar/[id]'>) {
  const { slug, id } = await params;
  const post = await loadManagedPost(id);
  // A post of another club is not reached through this one's address.
  if (!post || post.club.slug !== slug) notFound();
  return <PostEditor key={post.id} initial={post} clubSlug={slug} />;
}
