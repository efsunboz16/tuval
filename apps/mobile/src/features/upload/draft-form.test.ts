import { describe, expect, it } from 'vitest';

import { checkDraft, EMPTY_DRAFT, tagsOf, type DraftValues } from './draft-form';

const filled: DraftValues = {
  ...EMPTY_DRAFT,
  title: '  Gece Manzarası ',
  year: '2024',
  medium: 'suluboya',
  surface: 'kagit',
  heightCm: '42,5',
  widthCm: '30',
  tags: 'Deniz, İzmir, , deniz',
};

describe('checkDraft', () => {
  it('turns the typed fields into the draft body', () => {
    const result = checkDraft(filled);
    expect(result).toEqual({
      ok: true,
      draft: {
        title: 'Gece Manzarası',
        year: 2024,
        medium: 'suluboya',
        surface: 'kagit',
        heightCm: 42.5,
        widthCm: 30,
        tags: ['deniz', 'izmir'],
        visibility: 'profile',
      },
    });
  });

  it('leaves empty optional fields empty', () => {
    const result = checkDraft({ ...EMPTY_DRAFT, title: 'Eskiz', medium: 'karakalem' });
    expect(result.ok && result.draft).toMatchObject({ year: null, heightCm: null, tags: [] });
  });

  it('names every field to fix, in form order', () => {
    const result = checkDraft({
      ...EMPTY_DRAFT,
      year: '3000',
      heightCm: '12,34',
      widthCm: 'otuz',
      visibility: 'public',
    });
    expect(result).toEqual({
      ok: false,
      fields: ['title', 'year', 'medium', 'heightCm', 'widthCm', 'publicConsent'],
    });
  });

  it('needs consent for the public gallery and sends it', () => {
    const result = checkDraft({ ...filled, visibility: 'public', publicConsent: true });
    expect(result.ok && result.draft).toMatchObject({ visibility: 'public', publicConsent: true });
  });

  it('allows at most ten tags', () => {
    const tags = Array.from({ length: 11 }, (_, i) => `etiket${i}`).join(',');
    expect(checkDraft({ ...filled, tags })).toEqual({ ok: false, fields: ['tags'] });
  });
});

describe('tagsOf', () => {
  it('splits on commas and drops blanks', () => {
    expect(tagsOf(' manzara ,, deniz ')).toEqual(['manzara', 'deniz']);
  });
});
