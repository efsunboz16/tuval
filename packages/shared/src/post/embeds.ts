import { z } from 'zod';

/**
 * Artworks embedded in a post (ARCHITECTURE.md §5.7). The editor (ROADMAP 6.5) saves an
 * embed as a Tiptap node `{ type: 'artwork', attrs: { id } }` and renders it into
 * `contentHtml` as an empty placeholder, `<figure data-artwork="{id}"></figure>`. Readers
 * replace the placeholder with the work and its wall label, so the work is always shown
 * as it is now: hidden or deleted works simply drop out.
 */
export const POST_ARTWORK_NODE = 'artwork';

/** The most works one post embeds. */
export const POST_ARTWORKS_MAX = 24;

const uuid = z.uuid();

/** The placeholder `contentHtml` carries for an embedded work. */
export function postArtworkPlaceholder(id: string): string {
  return `<figure data-artwork="${id}"></figure>`;
}

/** The embedded works' ids in document order, without repeats, at most POST_ARTWORKS_MAX. */
export function postArtworkIds(content: unknown): string[] {
  const ids: string[] = [];
  const visit = (node: unknown) => {
    if (ids.length >= POST_ARTWORKS_MAX || typeof node !== 'object' || node === null) return;
    const { type, attrs, content: children } = node as Record<string, unknown>;
    if (type === POST_ARTWORK_NODE && typeof attrs === 'object' && attrs !== null) {
      const id = (attrs as Record<string, unknown>).id;
      if (uuid.safeParse(id).success && !ids.includes(id as string)) ids.push(id as string);
    }
    if (Array.isArray(children)) children.forEach(visit);
  };
  visit(content);
  return ids;
}

export type PostHtmlPart = { kind: 'html'; html: string } | { kind: 'artwork'; id: string };

const PLACEHOLDER = /<figure data-artwork="([0-9a-f-]{36})"><\/figure>/g;

/** `contentHtml` cut at the artwork placeholders, so a reader can put each work in place. */
export function splitPostHtml(html: string): PostHtmlPart[] {
  const parts: PostHtmlPart[] = [];
  let last = 0;
  for (const match of html.matchAll(PLACEHOLDER)) {
    const before = html.slice(last, match.index);
    if (before) parts.push({ kind: 'html', html: before });
    parts.push({ kind: 'artwork', id: match[1] ?? '' });
    last = match.index + match[0].length;
  }
  const rest = html.slice(last);
  if (rest) parts.push({ kind: 'html', html: rest });
  return parts;
}
