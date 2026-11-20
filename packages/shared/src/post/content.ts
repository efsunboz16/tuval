import { z } from 'zod';

import { POST_ARTWORK_NODE } from './embeds';

/**
 * The shape a post's `content` may take (ROADMAP 6.5, ARCHITECTURE.md §8.5): the Tiptap
 * JSON the editor saves, limited to the nodes and marks the post editor offers. The API
 * refuses anything else before it renders HTML, and sanitises what it renders as well.
 */

export const POST_HEADING_LEVELS = [2, 3] as const;

/** Text nodes, list items, everything: a post with more is not a post. */
export const POST_CONTENT_MAX_NODES = 5000;
/** Lists in lists in quotes: deeper than this is refused. */
export const POST_CONTENT_MAX_DEPTH = 12;
/** The JSON as sent, in characters. */
export const POST_CONTENT_MAX_CHARS = 200_000;
export const POST_IMAGE_ALT_MAX = 300;
export const POST_LINK_MAX = 2000;
/** Images placed in one post's text (the cover not counted). */
export const POST_IMAGES_MAX = 30;

/** Links go to web pages and mail addresses, nowhere else (no `javascript:`). */
export function isSafePostLink(href: string): boolean {
  if (href.length > POST_LINK_MAX) return false;
  try {
    const url = new URL(href);
    return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}

const linkMark = z.object({
  type: z.literal('link'),
  attrs: z.looseObject({ href: z.string().refine(isSafePostLink, 'Not an accepted link') }),
});
const simpleMark = z.object({ type: z.enum(['bold', 'italic']) });
const markSchema = z.union([simpleMark, linkMark]);

const textNode = z.object({
  type: z.literal('text'),
  text: z.string().min(1),
  marks: z.array(markSchema).max(3).optional(),
});
const hardBreak = z.object({ type: z.literal('hardBreak') });
const inline = z.union([textNode, hardBreak]);

const paragraph = z.object({
  type: z.literal('paragraph'),
  content: z.array(inline).optional(),
});
const heading = z.object({
  type: z.literal('heading'),
  attrs: z.looseObject({ level: z.union([z.literal(2), z.literal(3)]) }),
  content: z.array(inline).optional(),
});
const image = z.object({
  type: z.literal('image'),
  attrs: z.looseObject({
    src: z.url().max(POST_LINK_MAX),
    alt: z.string().trim().min(1).max(POST_IMAGE_ALT_MAX),
  }),
});
const artwork = z.object({
  type: z.literal(POST_ARTWORK_NODE),
  attrs: z.looseObject({ id: z.uuid() }),
});

type Block =
  | z.infer<typeof paragraph>
  | z.infer<typeof heading>
  | z.infer<typeof image>
  | z.infer<typeof artwork>
  | { type: 'blockquote'; content?: Block[] }
  | { type: 'bulletList' | 'orderedList'; attrs?: Record<string, unknown>; content: ListItem[] }
  | { type: 'horizontalRule' };
interface ListItem {
  type: 'listItem';
  content: Block[];
}

const block: z.ZodType<Block> = z.lazy(() =>
  z.union([
    paragraph,
    heading,
    image,
    artwork,
    z.object({ type: z.literal('blockquote'), content: z.array(block).optional() }),
    z.object({
      type: z.enum(['bulletList', 'orderedList']),
      attrs: z.looseObject({}).optional(),
      content: z.array(listItem).min(1),
    }),
    z.object({ type: z.literal('horizontalRule') }),
  ]),
);
const listItem: z.ZodType<ListItem> = z.lazy(() =>
  z.object({ type: z.literal('listItem'), content: z.array(block).min(1) }),
);

/** Depth, node count and images, which a schema cannot say on its own. */
function withinLimits(doc: unknown): boolean {
  let nodes = 0;
  let images = 0;
  const visit = (node: unknown, depth: number): boolean => {
    if (depth > POST_CONTENT_MAX_DEPTH || typeof node !== 'object' || node === null) {
      return depth <= POST_CONTENT_MAX_DEPTH;
    }
    nodes += 1;
    if (nodes > POST_CONTENT_MAX_NODES) return false;
    const { type, content } = node as Record<string, unknown>;
    if (type === 'image' && ++images > POST_IMAGES_MAX) return false;
    return !Array.isArray(content) || content.every((child) => visit(child, depth + 1));
  };
  return visit(doc, 0) && JSON.stringify(doc).length <= POST_CONTENT_MAX_CHARS;
}

export const postContentSchema = z
  .object({ type: z.literal('doc'), content: z.array(block) })
  .refine(withinLimits, 'The post is too long or too deeply nested');
export type PostContentDoc = z.infer<typeof postContentSchema>;
export type PostContentBlock = Block;
export type PostContentInline = z.infer<typeof inline>;

/** An empty document: what a new draft starts with. */
export const EMPTY_POST_CONTENT: PostContentDoc = { type: 'doc', content: [] };
