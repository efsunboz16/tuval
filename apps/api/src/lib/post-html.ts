import {
  POST_ARTWORK_NODE,
  postArtworkPlaceholder,
  type PostContentBlock,
  type PostContentDoc,
  type PostContentInline,
} from '@tuval/shared';
import sanitizeHtml from 'sanitize-html';

/**
 * A post's `contentHtml` (ARCHITECTURE.md §8.5): the editor's JSON, already checked
 * against `postContentSchema`, rendered here node by node, then passed through
 * `sanitize-html` with the same short allow-list. Two walls: the renderer only knows the
 * editor's nodes, and the sanitiser drops anything else that slipped through. Readers
 * insert the result as is.
 */

export interface PostHtmlOptions {
  /** Whether an image address is one of this post's own uploads; others are dropped. */
  imageAllowed: (src: string) => boolean;
}

const LINK_REL = 'noopener noreferrer nofollow';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderInline(node: PostContentInline): string {
  if (node.type === 'hardBreak') return '<br>';
  let html = escapeHtml(node.text);
  // Bold and italic inside, the link around them: one anchor per run of text.
  const marks = node.marks ?? [];
  if (marks.some((mark) => mark.type === 'italic')) html = `<em>${html}</em>`;
  if (marks.some((mark) => mark.type === 'bold')) html = `<strong>${html}</strong>`;
  for (const mark of marks) {
    if (mark.type === 'link') {
      html = `<a href="${escapeHtml(mark.attrs.href)}" rel="${LINK_REL}">${html}</a>`;
    }
  }
  return html;
}

const inlines = (content: PostContentInline[] | undefined) =>
  (content ?? []).map(renderInline).join('');

function renderBlock(node: PostContentBlock, options: PostHtmlOptions): string {
  const blocks = (content: PostContentBlock[] | undefined) =>
    (content ?? []).map((child) => renderBlock(child, options)).join('');
  switch (node.type) {
    case 'paragraph':
      return `<p>${inlines(node.content)}</p>`;
    case 'heading': {
      const tag = node.attrs.level === 2 ? 'h2' : 'h3';
      return `<${tag}>${inlines(node.content)}</${tag}>`;
    }
    case 'blockquote':
      return `<blockquote>${blocks(node.content)}</blockquote>`;
    case 'bulletList':
    case 'orderedList': {
      const tag = node.type === 'bulletList' ? 'ul' : 'ol';
      const items = node.content.map((item) => `<li>${blocks(item.content)}</li>`).join('');
      return `<${tag}>${items}</${tag}>`;
    }
    case 'horizontalRule':
      return '<hr>';
    case 'image':
      return options.imageAllowed(node.attrs.src)
        ? `<img src="${escapeHtml(node.attrs.src)}" alt="${escapeHtml(node.attrs.alt.trim())}">`
        : '';
    case POST_ARTWORK_NODE:
      return postArtworkPlaceholder(node.attrs.id);
  }
}

const SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: [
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
    'figure',
  ],
  allowedAttributes: { a: ['href', 'rel'], img: ['src', 'alt'], figure: ['data-artwork'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
  // Whatever the input said, links leave without the referrer and pass no ranking.
  transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: LINK_REL }) },
  disallowedTagsMode: 'discard',
};

/** The allow-list on its own, for HTML that did not come from the renderer (tests, seeds). */
export function sanitizePostHtml(html: string): string {
  return sanitizeHtml(html, SANITIZE);
}

export function renderPostHtml(doc: PostContentDoc, options: PostHtmlOptions): string {
  return sanitizePostHtml(doc.content.map((node) => renderBlock(node, options)).join(''));
}

/** Every image address in the document, for checking or cleaning up. */
export function postImageSources(doc: PostContentDoc): string[] {
  const sources: string[] = [];
  const visit = (node: PostContentBlock) => {
    if (node.type === 'image') sources.push(node.attrs.src);
    else if (node.type === 'blockquote') node.content?.forEach(visit);
    else if (node.type === 'bulletList' || node.type === 'orderedList') {
      node.content.forEach((item) => item.content.forEach(visit));
    }
  };
  doc.content.forEach(visit);
  return sources;
}
