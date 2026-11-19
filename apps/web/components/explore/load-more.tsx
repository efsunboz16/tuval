'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';

import { loadMoreWorks } from '@/app/(site)/kesfet/actions';
import { Button } from '@/components/ui/button';
import { CONTINUE_PARAM } from '@/lib/explore';

interface LoadMoreProps {
  /** The page's path, for the link to the next page when the script has not run. */
  path: string;
  /** The page's query string (filters), passed back so the next page is filtered alike. */
  query: string;
  /** Where the second page starts; null when the first page was the last. */
  cursor: string | null;
}

function nextHref(path: string, query: string, cursor: string): string {
  const params = new URLSearchParams(query);
  params.set(CONTINUE_PARAM, cursor);
  return `${path}?${params.toString()}`;
}

/** Start loading this far below the last row, so scrolling rarely meets the end. */
const AHEAD = '800px 0px';

/**
 * Infinite scroll for Keşfet (ROADMAP 5.4): the next page loads when the end of the
 * gallery comes near, or with the button, which is a plain link to the next page
 * without the script. Each page arrives already hung (server function), stacked after
 * the previous one. Screen readers hear how many works were added.
 */
export function LoadMore({ path, query, cursor: initialCursor }: LoadMoreProps) {
  const t = useTranslations('explore');
  const [pages, setPages] = useState<{ key: string; works: ReactNode }[]>([]);
  const [cursor, setCursor] = useState(initialCursor);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [announcement, setAnnouncement] = useState('');
  const loading = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const loadNext = useCallback(async () => {
    if (!cursor || loading.current) return;
    loading.current = true;
    setState('loading');
    try {
      const next = await loadMoreWorks(query, cursor);
      setPages((list) => [...list, { key: cursor, works: next.works }]);
      setCursor(next.nextCursor);
      setAnnouncement(t('loaded', { count: next.count }));
      setState('idle');
    } catch {
      setState('failed');
      setAnnouncement(t('loadFailed'));
    } finally {
      loading.current = false;
    }
  }, [cursor, query, t]);

  // Scrolling near the end loads the next page; after a failure only the button retries.
  useEffect(() => {
    const target = end.current;
    if (!target || !cursor || state !== 'idle') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadNext();
      },
      { rootMargin: AHEAD },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [cursor, loadNext, state]);

  const onClick = (event: MouseEvent) => {
    event.preventDefault();
    void loadNext();
  };

  return (
    <>
      {pages.map((page) => (
        <div key={page.key} data-slot="explore-page">
          {page.works}
        </div>
      ))}
      <div ref={end} className="grid justify-items-center gap-3 pt-8">
        {state === 'failed' ? (
          <p className="type-body text-muted-foreground">{t('loadFailed')}</p>
        ) : null}
        {cursor ? (
          <Button asChild variant="outline">
            <a
              href={nextHref(path, query, cursor)}
              onClick={onClick}
              aria-disabled={state === 'loading' || undefined}
            >
              {state === 'loading' ? t('loading') : t('more')}
            </a>
          </Button>
        ) : null}
        <p role="status" className="sr-only">
          {announcement}
        </p>
      </div>
    </>
  );
}
