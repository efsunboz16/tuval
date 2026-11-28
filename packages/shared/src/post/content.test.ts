import { describe, expect, it } from 'vitest';

import { isSafePostLink, POST_CONTENT_MAX_DEPTH, postContentSchema } from './content';

const doc = (...content: unknown[]) => ({ type: 'doc', content });
const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, marks });

describe('postContentSchema', () => {
  it('accepts what the editor makes', () => {
    const result = postContentSchema.safeParse(
      doc(
        { type: 'heading', attrs: { level: 2 }, content: [text('Sergi')] },
        {
          type: 'paragraph',
          content: [
            text('Kalın', [{ type: 'bold' }]),
            { type: 'hardBreak' },
            text('bağlantı', [{ type: 'link', attrs: { href: 'https://example.org' } }]),
          ],
        },
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('a')] }] }],
        },
        { type: 'blockquote', content: [{ type: 'paragraph' }] },
        { type: 'image', attrs: { src: 'https://cdn.example.org/posts/x.webp', alt: 'Afiş' } },
      ),
    );
    expect(result.success).toBe(true);
  });

  it('refuses unknown nodes and marks', () => {
    expect(postContentSchema.safeParse(doc({ type: 'iframe' })).success).toBe(false);
    expect(
      postContentSchema.safeParse(
        doc({ type: 'paragraph', content: [text('x', [{ type: 'highlight' }])] }),
      ).success,
    ).toBe(false);
    expect(postContentSchema.safeParse(doc({ type: 'heading', attrs: { level: 1 } })).success).toBe(
      false,
    );
  });

  it('refuses unsafe links and images without alt text', () => {
    const link = (href: string) =>
      doc({ type: 'paragraph', content: [text('x', [{ type: 'link', attrs: { href } }])] });
    expect(postContentSchema.safeParse(link('javascript:alert(1)')).success).toBe(false);
    expect(postContentSchema.safeParse(link('data:text/html,<b>')).success).toBe(false);
    expect(
      postContentSchema.safeParse(
        doc({ type: 'image', attrs: { src: 'https://cdn.example.org/a.webp', alt: '  ' } }),
      ).success,
    ).toBe(false);
  });

  it('refuses content nested too deep', () => {
    let node: unknown = { type: 'paragraph' };
    for (let level = 0; level <= POST_CONTENT_MAX_DEPTH; level += 1) {
      node = { type: 'blockquote', content: [node] };
    }
    expect(postContentSchema.safeParse(doc(node)).success).toBe(false);
  });
});

describe('isSafePostLink', () => {
  it('allows web and mail links only', () => {
    expect(isSafePostLink('https://example.org/a?b=c')).toBe(true);
    expect(isSafePostLink('mailto:kulup@example.org')).toBe(true);
    expect(isSafePostLink('JavaScript:alert(1)')).toBe(false);
    expect(isSafePostLink('/goreli')).toBe(false);
  });
});
