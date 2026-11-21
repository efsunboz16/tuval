import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { FeatureToggle } from '@/components/admin/feature-toggle';
import { EmptyState } from '@/components/ui/empty-state';
import { loadAdminFeatured } from '@/lib/admin';
import { artworkPath, postPath } from '@/lib/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.featured');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The "seçki" now (ROADMAP 6.9): works on the home page's wall, posts as its headline.
 * Things go in from their own pages ("Seçkiye al"); here they can be taken out.
 */
export default async function AdminFeaturedPage() {
  const featured = await loadAdminFeatured();
  if (!featured) notFound();
  const t = await getTranslations('admin.featured');
  const format = await getFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });

  const sections = [
    {
      key: 'artworks',
      title: t('artworks'),
      empty: t('noArtworks'),
      items: featured.artworks.map((work) => ({
        id: work.id,
        type: 'artwork' as const,
        title: work.title,
        detail: work.artistName,
        href: artworkPath(work.username, work.slug),
        featuredAt: work.featuredAt,
      })),
    },
    {
      key: 'posts',
      title: t('posts'),
      empty: t('noPosts'),
      items: featured.posts.map((post) => ({
        id: post.id,
        type: 'post' as const,
        title: post.title,
        detail: null,
        href: postPath(post.slug),
        featuredAt: post.featuredAt,
      })),
    },
  ];

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>
      {sections.map((section) => (
        <section
          key={section.key}
          aria-labelledby={`featured-${section.key}`}
          className="grid gap-3"
        >
          <h2 id={`featured-${section.key}`} className="type-h3">
            {section.title}
          </h2>
          {section.items.length === 0 ? (
            <EmptyState>{section.empty}</EmptyState>
          ) : (
            <ul className="grid border-t border-cetvel">
              {section.items.map((item) => (
                <li
                  key={item.id}
                  data-slot="featured-item"
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-cetvel py-3"
                >
                  <div className="grid gap-0.5">
                    <Link href={item.href} className="type-body underline-offset-4 hover:underline">
                      {item.title}
                    </Link>
                    <span className="type-label-info text-muted-foreground">
                      {[item.detail, t('since', { date: when(item.featuredAt) })]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <FeatureToggle type={item.type} id={item.id} featured />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
