import { describe, expect, it } from 'vitest';

import { normalize, SHORT_ID_ALPHABET, shortId, slugify, slugWithId } from './text';

describe('slugify', () => {
  it.each([
    ['Işık Çağı', 'isik-cagi'],
    ['İSTANBUL', 'istanbul'],
    ['IĞDIR', 'igdir'],
    ['ığdır', 'igdir'],
    ['Şölen Üzümü', 'solen-uzumu'],
    ['ÇĞİÖŞÜ çğıöşü', 'cgiosu-cgiosu'],
    ['Gece Manzarası', 'gece-manzarasi'],
    ['Efsun Yılmaz', 'efsun-yilmaz'],
  ])('handles Turkish letters: %s → %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('treats a decomposed dotted İ (I + U+0307) like the precomposed letter', () => {
    expect(slugify('İSTANBUL')).toBe('istanbul');
  });

  it('does not leave a combining dot behind for an already lowercased İ', () => {
    // What a non-Turkish toLowerCase() produces for "İ".
    expect(slugify('i̇stanbul')).toBe('istanbul');
  });

  it('maps English capital I to i as well', () => {
    expect(slugify('IMAGINE Iris')).toBe('imagine-iris');
  });

  it.each([
    ['Café Crème', 'cafe-creme'],
    ['Ångström naïve', 'angstrom-naive'],
    ['Straße', 'strasse'],
    ['Æther Œuvre', 'aether-oeuvre'],
    ['Łódź', 'lodz'],
    ['ﬁnal ﬂow', 'final-flow'],
  ])('strips other Latin diacritics: %s → %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('joins words across apostrophes instead of splitting them', () => {
    expect(slugify("Efsun'un Eseri")).toBe('efsunun-eseri');
    expect(slugify('Efsun’un Eseri')).toBe('efsunun-eseri');
  });

  it('collapses whitespace, punctuation and repeated separators', () => {
    expect(slugify('  Gece --  Manzarası!!  ')).toBe('gece-manzarasi');
    expect(slugify('yağlı_boya / tuval & kağıt')).toBe('yagli-boya-tuval-kagit');
    expect(slugify('a\tb\nc')).toBe('a-b-c');
  });

  it('keeps digits', () => {
    expect(slugify('Eskiz No. 12 (2024)')).toBe('eskiz-no-12-2024');
  });

  it('lowercases capitals that only appear after compatibility decomposition', () => {
    expect(slugify('Eser №5')).toBe('eser-no5');
    expect(slugify('Tuval™ Ⅳ')).toBe('tuvaltm-iv');
  });

  it('drops emoji and symbols', () => {
    expect(slugify('Deniz 🌊 Kıyısı ✨')).toBe('deniz-kiyisi');
  });

  it('returns an empty string when nothing usable remains', () => {
    expect(slugify('')).toBe('');
    expect(slugify('   ')).toBe('');
    expect(slugify('🎨✨')).toBe('');
    expect(slugify('!!! ???')).toBe('');
    expect(slugify('Привет мир')).toBe('');
    expect(slugify('مرحبا')).toBe('');
  });

  it('keeps the Latin part of mixed-script text', () => {
    expect(slugify('Tuval Привет 2024')).toBe('tuval-2024');
  });

  it('supports an empty separator for usernames', () => {
    expect(slugify('Efsun Yılmaz', { separator: '' })).toBe('efsunyilmaz');
    expect(slugify('Ayşe Nur Öztürk', { separator: '.' })).toBe('ayse.nur.ozturk');
  });

  it('cuts at a word boundary and never ends with a separator', () => {
    expect(slugify('bir iki üç dört beş', { maxLength: 11 })).toBe('bir-iki-uc');
    expect(slugify('bir iki üç dört beş', { maxLength: 10 })).toBe('bir-iki-uc');
    expect(slugify('bir iki üç dört beş', { maxLength: 9 })).toBe('bir-iki');
  });

  it('hard-cuts a single word that exceeds the limit', () => {
    expect(
      slugify('muvaffakiyetsizleştiricileştiriveremeyebileceklerimizdenmişsinizcesine', {
        maxLength: 12,
      }),
    ).toBe('muvaffakiyet');
  });

  it('defaults to at most 60 characters', () => {
    const slug = slugify('kelime '.repeat(40));
    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug.endsWith('-')).toBe(false);
  });

  it('is idempotent', () => {
    const once = slugify('Işık Çağı: Bir Sergi');
    expect(slugify(once)).toBe(once);
  });
});

describe('normalize', () => {
  it.each([
    ['Işık Çağı', 'isik cagi'],
    ['İSTANBUL', 'istanbul'],
    ['  Efsun   YILMAZ ', 'efsun yilmaz'],
    ["Efsun'un Eseri", 'efsunun eseri'],
    ['yağlı-boya, tuval', 'yagli boya tuval'],
    ['Café №5', 'cafe no5'],
  ])('%s → %s', (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it('makes differently cased and accented spellings comparable', () => {
    expect(normalize('IŞIK')).toBe(normalize('ışık'));
    expect(normalize('ISIK')).toBe(normalize('ışık'));
    expect(normalize('İstanbul')).toBe(normalize('istanbul'));
  });

  it('keeps non-Latin letters so those names stay searchable', () => {
    expect(normalize('Привет  Мир')).toBe('привет мир');
  });

  it('returns an empty string for empty or symbol-only input', () => {
    expect(normalize('')).toBe('');
    expect(normalize(' 🎨 !! ')).toBe('');
  });
});

describe('shortId', () => {
  it('is 4 characters by default', () => {
    expect(shortId()).toHaveLength(4);
  });

  it('honours the requested length', () => {
    expect(shortId(1)).toHaveLength(1);
    expect(shortId(12)).toHaveLength(12);
    expect(shortId(32)).toHaveLength(32);
  });

  it('only uses the unambiguous alphabet', () => {
    const allowed = new Set(SHORT_ID_ALPHABET);
    for (const char of shortId(32).repeat(1) +
      Array.from({ length: 200 }, () => shortId()).join('')) {
      expect(allowed.has(char)).toBe(true);
    }
    expect(SHORT_ID_ALPHABET).not.toMatch(/[01ilo]/);
  });

  it('is random enough that 1000 six-character ids do not repeat', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => shortId(6)));
    expect(ids.size).toBe(1000);
  });

  it('rejects invalid lengths', () => {
    expect(() => shortId(0)).toThrow(RangeError);
    expect(() => shortId(33)).toThrow(RangeError);
    expect(() => shortId(2.5)).toThrow(RangeError);
  });
});

describe('slugWithId', () => {
  it('appends a short id to the slug', () => {
    expect(slugWithId('Gece Manzarası')).toMatch(/^gece-manzarasi-[2-9a-z]{4}$/);
  });

  it('falls back to the id alone when the title yields no slug', () => {
    expect(slugWithId('🎨')).toMatch(/^[2-9a-z]{4}$/);
    expect(slugWithId('Привет')).toMatch(/^[2-9a-z]{4}$/);
  });

  it('produces different slugs for the same title', () => {
    const slugs = new Set(Array.from({ length: 20 }, () => slugWithId('İsimsiz')));
    expect(slugs.size).toBeGreaterThan(1);
  });

  it('applies maxLength to the title part only', () => {
    expect(slugWithId('bir iki üç dört beş', { maxLength: 9 })).toMatch(/^bir-iki-[2-9a-z]{4}$/);
  });
});
