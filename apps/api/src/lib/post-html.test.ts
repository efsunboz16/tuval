import { postContentSchema, splitPostHtml } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { renderPostHtml, sanitizePostHtml } from './post-html';

const OWN = 'https://cdn.example.org/posts/0190a000-0000-7000-8000-000000000001/';
const options = { imageAllowed: (src: string) => src.startsWith(OWN) };
const render = (...content: unknown[]) =>
  renderPostHtml(postContentSchema.parse({ type: 'doc', content }), options);
const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, marks });

describe('renderPostHtml', () => {
  it('renders the editor nodes', () => {
    expect(
      render(
        { type: 'heading', attrs: { level: 2 }, content: [text('Başlık')] },
        {
          type: 'paragraph',
          content: [
            text('kalın', [{ type: 'bold' }, { type: 'italic' }]),
            { type: 'hardBreak' },
            text('git', [{ type: 'link', attrs: { href: 'https://example.org/?a=1&b=2' } }]),
          ],
        },
        {
          type: 'orderedList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('bir')] }] }],
        },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [text('söz')] }] },
        { type: 'horizontalRule' },
      ),
    ).toBe(
      '<h2>Başlık</h2>' +
        '<p><strong><em>kalın</em></strong><br />' +
        '<a href="https://example.org/?a=1&amp;b=2" rel="noopener noreferrer nofollow">git</a></p>' +
        '<ol><li><p>bir</p></li></ol>' +
        '<blockquote><p>söz</p></blockquote><hr />',
    );
  });

  it('escapes text, so markup typed into the editor stays text', () => {
    const html = render({
      type: 'paragraph',
      content: [text('<script>alert(1)</script><img src=x onerror=alert(1)>')],
    });
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
  });

  it('keeps only the post’s own images, with their alt text', () => {
    const html = render(
      { type: 'image', attrs: { src: `${OWN}abcdef12.webp`, alt: 'Afiş "yeni"' } },
      { type: 'image', attrs: { src: 'https://evil.example/track.png', alt: 'x' } },
    );
    expect(html).toBe(`<img src="${OWN}abcdef12.webp" alt="Afiş &quot;yeni&quot;" />`);
  });

  it('leaves artwork placeholders as readers expect them', () => {
    const id = '0190a000-0000-7000-8000-0000000000aa';
    const html = render(
      { type: 'paragraph', content: [text('önce')] },
      { type: 'artwork', attrs: { id } },
    );
    expect(splitPostHtml(html)).toEqual([
      { kind: 'html', html: '<p>önce</p>' },
      { kind: 'artwork', id },
    ]);
  });
});

describe('sanitizePostHtml', () => {
  it('drops what the allow-list does not name', () => {
    expect(
      sanitizePostHtml(
        '<p onclick="x()" style="color:red">a</p><iframe src="https://x"></iframe>' +
          '<a href="javascript:alert(1)" target="_blank">b</a><svg><script>1</script></svg>',
      ),
    ).toBe('<p>a</p><a rel="noopener noreferrer nofollow">b</a>');
  });
});
