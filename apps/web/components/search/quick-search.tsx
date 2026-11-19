'use client';

import { searchTextQuerySchema, type SearchSummary } from '@tuval/shared';
import { SearchIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { initialsOf } from '@/lib/initials';
import { artworkPath, portfolioPath, SEARCH_PATH } from '@/lib/paths';
import { cn } from '@/lib/utils';

/** Wait this long after the last key before asking (DESIGN.md §6: no spinners). */
const DEBOUNCE_MS = 250;
/** How many of each kind the dialog lists; the search page has the rest. */
const QUICK_SIZE = 5;

interface Option {
  id: string;
  href: string;
  group: 'artists' | 'artworks' | 'all';
  content: ReactNode;
}

type State =
  | { kind: 'idle' }
  | { kind: 'searching' }
  | { kind: 'done'; summary: SearchSummary }
  | { kind: 'failed' };

/** The key to press, as the visitor's keyboard labels it: ⌘K on Apple devices, Ctrl K elsewhere. */
const shortcutLabel = () => (/mac|iphone|ipad/i.test(navigator.userAgent) ? '⌘K' : 'Ctrl K');
const noSubscription = () => () => undefined;

const allResultsHref = (text: string) => `${SEARCH_PATH}?${new URLSearchParams({ q: text })}`;

/**
 * Quick search in the header (ROADMAP 5.6): the "Ara" link opens a dialog instead of the
 * page (it stays a plain link without the script), as does ⌘K / Ctrl K anywhere. Results
 * come as you type: up to five artists and five works, then all results on /ara. A
 * combobox: arrow keys move through the options, Enter opens one, Escape closes.
 */
export function QuickSearch({ label }: { label: string }) {
  const t = useTranslations('search');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [result, setResult] = useState<State>({ kind: 'idle' });
  const [active, setActive] = useState(-1);
  const shortcut = useSyncExternalStore(noSubscription, shortcutLabel, () => null);
  const listId = useId();
  // Where focus goes back to on closing: the link, or whatever had it when ⌘K was pressed.
  const returnTo = useRef<HTMLElement | null>(null);
  // Too short to search: nothing to show, whatever an earlier query left behind.
  const searchable = searchTextQuerySchema.safeParse(text).success;
  const state: State = searchable ? result : { kind: 'idle' };

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey) {
        event.preventDefault();
        if (document.activeElement instanceof HTMLElement)
          returnTo.current = document.activeElement;
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Search as the visitor types, once they pause; a newer query cancels the older one.
  useEffect(() => {
    if (!searchable) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setResult({ kind: 'searching' });
      api.search
        .$get({ query: { q: text } }, { init: { signal: controller.signal } })
        .then(async (res) => {
          if (!res.ok) throw new Error(`GET /search failed with ${res.status}`);
          setResult({ kind: 'done', summary: await res.json() });
          setActive(-1);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ kind: 'failed' });
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, searchable]);

  const close = useCallback(() => {
    setOpen(false);
    setText('');
    setResult({ kind: 'idle' });
    setActive(-1);
  }, []);

  const go = (href: string) => {
    close();
    router.push(href);
  };

  const summary = state.kind === 'done' ? state.summary : null;
  const options: Option[] = summary
    ? [
        ...summary.artists.items.slice(0, QUICK_SIZE).map((artist) => ({
          id: `${listId}-a-${artist.username}`,
          href: portfolioPath(artist.username),
          group: 'artists' as const,
          content: (
            <>
              <span
                aria-hidden
                className="grid size-10 shrink-0 place-items-center overflow-hidden bg-gesso type-small text-muted-foreground"
              >
                {artist.avatarUrl ? (
                  // A processed square avatar from our storage; cropping is allowed for avatars.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={artist.avatarUrl} alt="" className="size-full object-cover" />
                ) : (
                  initialsOf(artist.firstName, artist.lastName)
                )}
              </span>
              <span className="grid">
                <span className="type-label">{`${artist.firstName} ${artist.lastName}`}</span>
                {artist.title ? (
                  <span className="type-label-info text-muted-foreground">{artist.title}</span>
                ) : null}
              </span>
            </>
          ),
        })),
        ...summary.artworks.items.slice(0, QUICK_SIZE).map((artwork) => ({
          id: `${listId}-w-${artwork.id}`,
          href: artworkPath(artwork.artist.username, artwork.slug),
          group: 'artworks' as const,
          content: (
            <>
              <span aria-hidden className="grid size-10 shrink-0 place-items-center bg-gesso p-1">
                <ArtworkImage
                  image={artwork.image}
                  alt=""
                  sizes="40px"
                  className={artwork.image.aspectRatio >= 1 ? 'w-full' : 'h-full'}
                />
              </span>
              <span className="grid">
                <span className="type-artwork-title">{artwork.title}</span>
                <span className="type-label-info text-muted-foreground">
                  {`${artwork.artist.firstName} ${artwork.artist.lastName}`}
                </span>
              </span>
            </>
          ),
        })),
        {
          id: `${listId}-all`,
          href: allResultsHref(text.trim()),
          group: 'all' as const,
          content: (
            <span className="type-label underline underline-offset-4">
              {t('quick.all', { q: text.trim() })}
            </span>
          ),
        },
      ]
    : [];
  const resultCount = summary
    ? Math.min(summary.artists.items.length, QUICK_SIZE) +
      Math.min(summary.artworks.items.length, QUICK_SIZE)
    : 0;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // -1 is the field itself: down from the last option, or up from the first, returns there.
      setActive((index) => {
        const next = index + step;
        if (next < -1) return options.length - 1;
        return next >= options.length ? -1 : next;
      });
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const option = options[active];
      if (option) go(option.href);
      else if (searchable) go(allResultsHref(text.trim()));
    }
  };
  const activeOption = options[active];

  const status =
    state.kind === 'searching'
      ? t('quick.searching')
      : state.kind === 'failed'
        ? t('quick.failed')
        : state.kind === 'done'
          ? resultCount === 0
            ? t('quick.empty')
            : t('quick.results', { count: resultCount })
          : '';

  const openDialog = (event: MouseEvent) => {
    // Plain clicks open the dialog; a new tab or window still follows the link.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    returnTo.current = event.currentTarget as HTMLElement;
    setOpen(true);
  };

  const group = (name: 'artists' | 'artworks' | 'all', heading: string | null) => {
    const items = options.filter((option) => option.group === name);
    if (items.length === 0) return null;
    return (
      <li role="presentation" className="grid gap-1">
        {heading ? (
          <span aria-hidden className="px-2 pt-2 type-meta text-muted-foreground">
            {heading}
          </span>
        ) : null}
        <ul role="group" aria-label={heading ?? undefined} className="grid">
          {items.map((option) => {
            const selected = option.id === activeOption?.id;
            return (
              <li
                key={option.id}
                id={option.id}
                role="option"
                aria-selected={selected}
                onClick={() => go(option.href)}
                onMouseMove={() => setActive(options.indexOf(option))}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-control px-2 py-2',
                  // Menu and list items show focus inverted (DESIGN.md §6).
                  selected &&
                    'bg-primary text-primary-foreground [&_.text-muted-foreground]:text-primary-foreground',
                )}
              >
                {option.content}
              </li>
            );
          })}
        </ul>
      </li>
    );
  };

  return (
    <>
      <Button asChild variant="ghost" className="max-lg:size-10 max-lg:px-0">
        <a href={SEARCH_PATH} onClick={openDialog} aria-keyshortcuts="Meta+K Control+K">
          <SearchIcon />
          <span className="max-lg:sr-only">{label}</span>
          {shortcut ? (
            <kbd aria-hidden className="hidden type-meta text-muted-foreground lg:inline">
              {shortcut}
            </kbd>
          ) : null}
        </a>
      </Button>

      <Dialog open={open} onOpenChange={(value) => (value ? setOpen(true) : close())}>
        <DialogContent
          className="top-[12vh] translate-y-0 gap-3 sm:max-w-xl"
          data-slot="quick-search"
          onCloseAutoFocus={(event) => {
            // Opened without a Radix trigger: give focus back by hand. After choosing a
            // result the page changes, and focus starts there instead.
            if (returnTo.current?.isConnected) {
              event.preventDefault();
              returnTo.current.focus();
            }
          }}
        >
          <DialogTitle className="sr-only">{t('quick.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('quick.hint')}</DialogDescription>
          <div className="flex items-center gap-2 border-b border-cetvel pr-8 pb-3">
            <SearchIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <input
              role="combobox"
              aria-expanded={options.length > 0}
              aria-controls={listId}
              aria-activedescendant={activeOption?.id}
              aria-autocomplete="list"
              aria-label={t('label')}
              type="search"
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t('placeholder')}
              autoComplete="off"
              maxLength={100}
              className="h-10 w-full bg-transparent type-title outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={t('quick.title')} className="grid gap-2">
            {group('artists', t('quick.artists'))}
            {group('artworks', t('quick.artworks'))}
            {group('all', null)}
          </ul>
          <p role="status" className="type-label-info text-muted-foreground">
            {status || (shortcut ? t('quick.shortcut', { keys: shortcut }) : '')}
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
