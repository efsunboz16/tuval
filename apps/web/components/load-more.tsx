'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { CONTINUE_PARAM } from '@/lib/paths';

/** What a server function returns for the next page. */
export interface MorePage {
  /** The page, rendered on the server. */
  node: ReactNode;
  nextCursor: string | null;
  /** Read out once it is in place, e.g. "24 eser daha asıldı." */
  announcement: string;
}

interface LoadMoreProps {
  /** A server function: the next page for these filters, after this cursor. */
  load: (query: string, cursor: string) => Promise<MorePage>;
  text: { more: string; loading: string; failed: string };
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
 * Infinite scroll (Keşfet, ROADMAP 5.4; Magazin, 5.5): the next page loads when the end
 * of the list comes near, or with the button, which is a plain link to the next page
 * without the script. Each page arrives rendered on the server, stacked after the
 * previous one as a sibling (so the list's own gap applies). Screen readers hear what
 * was added.
 */
export function LoadMore({ load, text, path, query, cursor: initialCursor }: LoadMoreProps) {
  const [pages, setPages] = useState<{ key: string; node: ReactNode }[]>([]);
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
      const next = await load(query, cursor);
      setPages((list) => [...list, { key: cursor, node: next.node }]);
      setCursor(next.nextCursor);
      setAnnouncement(next.announcement);
      setState('idle');
    } catch {
      setState('failed');
      setAnnouncement(text.failed);
    } finally {
      loading.current = false;
    }
  }, [cursor, load, query, text.failed]);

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
        <div key={page.key} data-slot="load-more-page">
          {page.node}
        </div>
      ))}
      <div ref={end} className="grid justify-items-center gap-3 pt-8">
        {state === 'failed' ? (
          <p className="type-body text-muted-foreground">{text.failed}</p>
        ) : null}
        {cursor ? (
          <Button asChild variant="outline">
            <a
              href={nextHref(path, query, cursor)}
              onClick={onClick}
              aria-disabled={state === 'loading' || undefined}
            >
              {state === 'loading' ? text.loading : text.more}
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
