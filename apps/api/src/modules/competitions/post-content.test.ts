import { postContentSchema, POST_EXCERPT_MAX } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { renderPostHtml } from '../../lib/post-html';
import { announcementContent, excerptOf, resultsContent } from './post-content';

const render = (doc: Parameters<typeof renderPostHtml>[0]) =>
  renderPostHtml(doc, { imageAllowed: () => false });

describe('competition post content', () => {
  it('turns the description and rules into a post the editor would make', () => {
    const doc = announcementContent(
      ['Konu serbest.\nİkinci satır.', 'Sonuçlar sergide.'],
      ['Kişi başı bir eser.'],
    );
    expect(postContentSchema.safeParse(doc).success).toBe(true);
    expect(render(doc)).toBe(
      '<p>Konu serbest.<br />İkinci satır.</p><p>Sonuçlar sergide.</p><ul><li><p>Kişi başı bir eser.</p></li></ul>',
    );
  });

  it('lists the placings with their works, escaping what was typed', () => {
    const id = '0190f0f0-0000-7000-8000-000000000001';
    const doc = resultsContent([
      { award: 'Birincilik', artistName: 'Elif <Aydın>', artworkTitle: 'Kuşlar', artworkId: id },
    ]);
    expect(postContentSchema.safeParse(doc).success).toBe(true);
    const html = render(doc);
    expect(html).toContain('<strong>Birincilik</strong> — Elif &lt;Aydın&gt;, <em>Kuşlar</em>');
    expect(html).toContain(`data-artwork="${id}"`);
  });

  it('cuts the excerpt at a word', () => {
    expect(excerptOf([])).toBeNull();
    expect(excerptOf(['  Kısa  metin. '])).toBe('Kısa metin.');
    const long = excerptOf([`${'kelime '.repeat(60)}`]) ?? '';
    expect(long.length).toBeLessThanOrEqual(POST_EXCERPT_MAX);
    expect(long.endsWith('kelime…')).toBe(true);
  });
});
