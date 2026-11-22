import { postContentSchema } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { docToText, textToDoc } from './post-text';

describe('textToDoc', () => {
  it('parts paragraphs at blank lines and keeps line breaks', () => {
    const doc = textToDoc('İlk satır\nikinci satır\n\n\nYeni paragraf');
    expect(doc).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'İlk satır' },
            { type: 'hardBreak' },
            { type: 'text', text: 'ikinci satır' },
          ],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'Yeni paragraf' }] },
      ],
    });
    expect(postContentSchema.safeParse(doc).success).toBe(true);
  });

  it('reads "## " and "### " as headings', () => {
    const doc = textToDoc('## Program\nSaat 10.00\n\n### Yer\n\nKordon');
    expect(doc.content).toEqual([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Program' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Saat 10.00' }] },
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Yer' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Kordon' }] },
    ]);
    expect(postContentSchema.safeParse(doc).success).toBe(true);
  });

  it('makes an empty document from blank text', () => {
    expect(textToDoc('  \n\n ')).toEqual({ type: 'doc', content: [] });
  });
});

describe('docToText', () => {
  it('turns plain content back into the same text', () => {
    const text = '## Program\n\nİlk satır\nikinci satır\n\nSon paragraf';
    expect(docToText(textToDoc(text))).toBe(text);
  });

  it('skips empty paragraphs', () => {
    expect(
      docToText({
        type: 'doc',
        content: [
          { type: 'paragraph' },
          { type: 'paragraph', content: [{ type: 'text', text: 'A' }] },
        ],
      }),
    ).toBe('A');
  });

  it('is null for anything plain text would lose', () => {
    const bold = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'A', marks: [{ type: 'bold' }] }] },
      ],
    };
    const image = { type: 'doc', content: [{ type: 'image', attrs: { src: 'x' } }] };
    const list = { type: 'doc', content: [{ type: 'bulletList', content: [] }] };
    expect(docToText(bold)).toBeNull();
    expect(docToText(image)).toBeNull();
    expect(docToText(list)).toBeNull();
  });
});
