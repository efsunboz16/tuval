/**
 * Turkish-aware text helpers. The single source of truth for search normalisation
 * and URL slugs across web, mobile and API. Do not copy this logic elsewhere.
 */

// Web Crypto exists in Node, browsers and (with a polyfill) React Native. Declared
// locally because this package compiles without DOM or Node type libraries.
declare const crypto: { getRandomValues<T extends Uint8Array>(array: T): T };

const TURKISH_TO_ASCII: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
};

/** Latin letters that have no canonical decomposition, so NFKD alone leaves them untouched. */
const LATIN_TO_ASCII: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  ł: 'l',
  þ: 'th',
};

const APOSTROPHES = /['’‘ʼ`´]/g;

/**
 * Lowercases with Turkish rules and reduces Latin letters to plain a-z.
 * Non-Latin letters are kept; callers decide what to do with them.
 */
function fold(text: string): string {
  return (
    text
      // Compose first so "I" + combining dot (U+0307) becomes a single "İ".
      .normalize('NFC')
      // Turkish casing done by hand so the result never depends on the runtime's ICU data.
      .replace(/İ/g, 'i')
      .replace(/I/g, 'ı')
      .toLocaleLowerCase('tr-TR')
      .replace(/[çğıöşü]/g, (char) => TURKISH_TO_ASCII[char] ?? char)
      .replace(/[ßæœøđðłþ]/g, (char) => LATIN_TO_ASCII[char] ?? char)
      // Decompose what is left (é → e + accent, ﬁ → fi) and drop the accents.
      .normalize('NFKD')
      .replace(/\p{M}+/gu, '')
      // Compatibility forms can expand to capitals (№ → No, ™ → TM, Ⅳ → IV).
      // Everything Turkish is already folded, so plain lowercasing is correct here.
      .toLowerCase()
      // "Efsun'un" should read "efsunun", not "efsun un".
      .replace(APOSTROPHES, '')
  );
}

/**
 * Canonical form for search and comparison: lowercase, accent-free, single spaces.
 * Store this in `searchText` columns and apply it to the user's query as well.
 *
 * @example normalize('Işık Çağı') // 'isik cagi'
 */
export function normalize(text: string): string {
  return fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface SlugifyOptions {
  /** Placed between words. Pass `''` for usernames. Default `'-'`. */
  separator?: string;
  /** Upper bound on the result; cut at a word boundary. Default 60. */
  maxLength?: number;
}

/**
 * URL-safe slug containing only a-z, 0-9 and the separator.
 * Returns `''` when the text has no Latin letters or digits (e.g. only emoji,
 * or a non-Latin script); callers must handle that case.
 *
 * @example slugify('Işık Çağı') // 'isik-cagi'
 */
export function slugify(text: string, options: SlugifyOptions = {}): string {
  const { separator = '-', maxLength = 60 } = options;
  const words = fold(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  let slug = '';
  for (const word of words) {
    const next = slug ? `${slug}${separator}${word}` : word;
    if (next.length > maxLength) break;
    slug = next;
  }

  // A single word longer than the limit: a hard cut beats an empty slug.
  if (!slug && words[0]) slug = words[0].slice(0, maxLength);
  return slug;
}

/** No 0/o, 1/l/i: short IDs get read aloud and typed by hand. */
export const SHORT_ID_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

/**
 * Random short identifier, e.g. `k3f9`. Disambiguates slugs; it is not a secret
 * and must not be used for access control.
 */
export function shortId(length = 4): string {
  if (!Number.isInteger(length) || length < 1 || length > 32) {
    throw new RangeError('shortId length must be an integer between 1 and 32');
  }

  let id = '';
  while (id.length < length) {
    // 5 random bits give 0..31; index 31 is rejected so every character is equally likely.
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      const char = SHORT_ID_ALPHABET[byte & 31];
      if (char !== undefined && id.length < length) id += char;
    }
  }
  return id;
}

/**
 * Readable slug with a short ID suffix: `gece-manzarasi-k3f9`.
 * Falls back to the short ID alone when the title produces no slug.
 */
export function slugWithId(title: string, options: Pick<SlugifyOptions, 'maxLength'> = {}): string {
  const base = slugify(title, options);
  const id = shortId();
  return base ? `${base}-${id}` : id;
}
