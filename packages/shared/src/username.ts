import { z } from 'zod';

import { slugify } from './text';

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;

/** Lowercase, starts with a letter, then letters, digits, dots or underscores. */
export const USERNAME_PATTERN = /^[a-z][a-z0-9._]{2,29}$/;

/**
 * Names that would collide with site routes, look official, or confuse support.
 * Portfolios live at /@username, so every top-level path segment belongs here.
 */
export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  // routes
  'admin',
  'api',
  'ara',
  'davet',
  'eposta-dogrula',
  'giris',
  'hosgeldin',
  'internal',
  'kayit',
  'kesfet',
  'kulupler',
  'm',
  'magazin',
  'panel',
  'sifre-sifirla',
  'tasarim',
  'u',
  'yarismalar',
  // legal and help pages
  'cerezler',
  'gizlilik',
  'hakkinda',
  'iletisim',
  'kullanim-sartlari',
  'kvkk',
  'yardim',
  // brand and roles
  'tuval',
  'destek',
  'editor',
  'moderator',
  'root',
  'sistem',
  'support',
  'yonetici',
  'yonetim',
  // technical
  'null',
  'undefined',
  'www',
  'static',
  'assets',
]);

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(username);
}

/** Validates a username a person typed. Error messages are codes; the UI translates them. */
export const usernameSchema = z
  .string()
  .regex(USERNAME_PATTERN, 'USERNAME_INVALID')
  .refine((value) => !/[._]{2}/.test(value) && !/[._]$/.test(value), 'USERNAME_INVALID')
  .refine((value) => !isReservedUsername(value), 'USERNAME_RESERVED');

export function isValidUsername(username: string): boolean {
  return usernameSchema.safeParse(username).success;
}

/** Used when a name yields nothing usable (e.g. written entirely in a non-Latin script). */
export const FALLBACK_USERNAME_BASE = 'sanatci';

/**
 * Username suggestions for a person's name, best first:
 * `efsunyilmaz`, `efsun.yilmaz`, `efsunyilmaz2`, `efsunyilmaz3`, …
 * Every yielded value is valid and not reserved. The sequence never ends; the caller
 * takes the first one that is free.
 */
export function* usernameCandidates(firstName: string, lastName: string): Generator<string> {
  const fullName = `${firstName} ${lastName}`;

  let base = slugify(fullName, { separator: '', maxLength: USERNAME_MAX_LENGTH });
  // Must start with a letter and be long enough; otherwise fall back.
  base = base.replace(/^[0-9]+/, '');
  if (base.length < USERNAME_MIN_LENGTH) base = FALLBACK_USERNAME_BASE;

  if (isValidUsername(base)) yield base;

  const dotted = slugify(fullName, { separator: '.', maxLength: USERNAME_MAX_LENGTH });
  if (dotted !== base && isValidUsername(dotted)) yield dotted;

  for (let n = 2; ; n += 1) {
    const suffix = String(n);
    const candidate = base.slice(0, USERNAME_MAX_LENGTH - suffix.length) + suffix;
    if (isValidUsername(candidate)) yield candidate;
  }
}

/** Splits a display name into first and last name: the last word is the surname. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return { firstName: words[0] ?? '', lastName: '' };
  return { firstName: words.slice(0, -1).join(' '), lastName: words.at(-1) ?? '' };
}
