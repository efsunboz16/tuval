import { describe, expect, it } from 'vitest';

import { parsePostHtml, textOf } from './post-html';

describe('parsePostHtml', () => {
  it('keeps the allowed blocks and inline marks', () => {
    const nodes = parsePostHtml(
      '<h2>Başlık</h2>\n<p>Bir <strong>kalın</strong> ve <em>eğik</em> &amp; <a href="https://ornek.com" rel="nofollow">bağlantı</a><br>satır</p>',
    );
    expect(nodes).toEqual([
      { kind: 'element', tag: 'h2', attrs: {}, children: [{ kind: 'text', text: 'Başlık' }] },
      {
        kind: 'element',
        tag: 'p',
        attrs: {},
        children: [
          { kind: 'text', text: 'Bir ' },
          {
            kind: 'element',
            tag: 'strong',
            attrs: {},
            children: [{ kind: 'text', text: 'kalın' }],
          },
          { kind: 'text', text: ' ve ' },
          { kind: 'element', tag: 'em', attrs: {}, children: [{ kind: 'text', text: 'eğik' }] },
          { kind: 'text', text: ' & ' },
          {
            kind: 'element',
            tag: 'a',
            attrs: { href: 'https://ornek.com' },
            children: [{ kind: 'text', text: 'bağlantı' }],
          },
          { kind: 'element', tag: 'br', attrs: {}, children: [] },
          { kind: 'text', text: 'satır' },
        ],
      },
    ]);
  });

  it('drops unknown tags but keeps their text, and refuses unsafe urls', () => {
    const nodes = parsePostHtml(
      '<p><span>iç</span> <a href="javascript:alert(1)">x</a></p><img src="data:image/png;base64,AA"><img src="https://x/a.webp" alt="Bir resim">',
    );
    expect(nodes).toEqual([
      {
        kind: 'element',
        tag: 'p',
        attrs: {},
        children: [
          { kind: 'text', text: 'iç ' },
          { kind: 'element', tag: 'a', attrs: {}, children: [{ kind: 'text', text: 'x' }] },
        ],
      },
      {
        kind: 'element',
        tag: 'img',
        attrs: { src: 'https://x/a.webp', alt: 'Bir resim' },
        children: [],
      },
    ]);
  });

  it('reads lists without the whitespace between items', () => {
    const nodes = parsePostHtml('<ul>\n  <li>bir</li>\n  <li>iki</li>\n</ul>');
    expect(nodes[0]?.kind === 'element' && nodes[0].children).toHaveLength(2);
    expect(textOf(nodes)).toBe('biriki');
  });
});
