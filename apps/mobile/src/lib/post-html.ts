import { Parser } from 'htmlparser2';

/**
 * A post's `contentHtml` as a small tree the app draws with native views
 * (ARCHITECTURE.md §5.7). The API sanitises it to a fixed allow-list when the post is
 * saved (apps/api/src/lib/post-html.ts); anything else that might appear is dropped
 * here as well, keeping its text.
 */
export type HtmlNode =
  | { kind: 'text'; text: string }
  | { kind: 'element'; tag: HtmlTag; attrs: Record<string, string>; children: HtmlNode[] };

export const HTML_TAGS = [
  'p',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'br',
  'hr',
  'strong',
  'em',
  'a',
  'img',
] as const;
export type HtmlTag = (typeof HTML_TAGS)[number];

const VOID = new Set(['br', 'hr', 'img']);

function isTag(name: string): name is HtmlTag {
  return (HTML_TAGS as readonly string[]).includes(name);
}

const ATTRS: Partial<Record<HtmlTag, string[]>> = { a: ['href'], img: ['src', 'alt'] };

/** Only http(s) and mailto links and http(s) images, as the API allows. */
function safeUrl(value: string, allowMail: boolean): boolean {
  return /^https?:\/\//i.test(value) || (allowMail && /^mailto:/i.test(value));
}

export function parsePostHtml(html: string): HtmlNode[] {
  const root: HtmlNode[] = [];
  // null marks an element we drop: its text still lands in the parent.
  const stack: ({ children: HtmlNode[] } | null)[] = [{ children: root }];
  const parent = () => {
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      const entry = stack[index];
      if (entry) return entry.children;
    }
    return root;
  };

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (!isTag(name)) {
          if (!VOID.has(name)) stack.push(null);
          return;
        }
        const attrs: Record<string, string> = {};
        for (const key of ATTRS[name] ?? []) {
          const value = attributes[key];
          if (value !== undefined) attrs[key] = value;
        }
        if (name === 'a' && attrs.href && !safeUrl(attrs.href, true)) delete attrs.href;
        if (name === 'img' && !(attrs.src && safeUrl(attrs.src, false))) {
          return; // void: nothing pushed
        }
        const element: HtmlNode = { kind: 'element', tag: name, attrs, children: [] };
        parent().push(element);
        if (!VOID.has(name)) stack.push(element);
      },
      ontext(text) {
        const siblings = parent();
        const last = siblings.at(-1);
        if (last?.kind === 'text') last.text += text;
        else siblings.push({ kind: 'text', text });
      },
      onclosetag(name) {
        if (VOID.has(name)) return;
        stack.pop();
      },
    },
    { decodeEntities: true, lowerCaseTags: true },
  );
  parser.write(html);
  parser.end();
  return trimWhitespace(root);
}

/** Whitespace-only text between blocks is markup formatting, not content. */
function trimWhitespace(nodes: HtmlNode[]): HtmlNode[] {
  return nodes
    .filter((node) => node.kind !== 'text' || node.text.trim() !== '')
    .map((node) =>
      node.kind === 'element' && ['ul', 'ol', 'blockquote'].includes(node.tag)
        ? { ...node, children: trimWhitespace(node.children) }
        : node,
    );
}

/** The plain text of a node, for accessibility labels. */
export function textOf(nodes: HtmlNode[]): string {
  return nodes
    .map((node) =>
      node.kind === 'text' ? node.text : node.tag === 'br' ? '\n' : textOf(node.children),
    )
    .join('');
}
