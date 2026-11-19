import { describe, expect, it } from 'vitest';

import { postArtworkIds, postArtworkPlaceholder, POST_ARTWORKS_MAX, splitPostHtml } from './embeds';

const a = '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f70';
const b = '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f71';
const embed = (id: unknown) => ({ type: 'artwork', attrs: { id } });

describe('postArtworkIds', () => {
  it('finds embedded works in document order, nested too, once each', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Giriş' }] },
        embed(b),
        { type: 'blockquote', content: [embed(a), embed(b)] },
      ],
    };
    expect(postArtworkIds(doc)).toEqual([b, a]);
  });

  it('ignores what is not an embed of a valid id', () => {
    expect(postArtworkIds(null)).toEqual([]);
    expect(postArtworkIds({ type: 'doc', content: [embed('1 or 1=1'), embed(42)] })).toEqual([]);
    expect(postArtworkIds({ type: 'image', attrs: { id: a } })).toEqual([]);
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: POST_ARTWORKS_MAX + 5 }, (_, n) =>
      embed(`019a8f2e-7c3b-7d4a-9e1f-${String(n).padStart(12, '0')}`),
    );
    expect(postArtworkIds({ type: 'doc', content: many })).toHaveLength(POST_ARTWORKS_MAX);
  });
});

describe('splitPostHtml', () => {
  it('cuts the HTML at each placeholder', () => {
    const html = `<p>Bir</p>${postArtworkPlaceholder(a)}<p>İki</p>${postArtworkPlaceholder(b)}`;
    expect(splitPostHtml(html)).toEqual([
      { kind: 'html', html: '<p>Bir</p>' },
      { kind: 'artwork', id: a },
      { kind: 'html', html: '<p>İki</p>' },
      { kind: 'artwork', id: b },
    ]);
  });

  it('leaves HTML without placeholders whole', () => {
    expect(splitPostHtml('<p>Yalnızca metin</p>')).toEqual([
      { kind: 'html', html: '<p>Yalnızca metin</p>' },
    ]);
    expect(splitPostHtml('')).toEqual([]);
  });
});
