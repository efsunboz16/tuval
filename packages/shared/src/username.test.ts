import { describe, expect, it } from 'vitest';

import {
  isReservedUsername,
  isValidUsername,
  RESERVED_USERNAMES,
  splitName,
  usernameCandidates,
  usernameSchema,
} from './username';

function take(generator: Generator<string>, count: number): string[] {
  const values: string[] = [];
  for (const value of generator) {
    values.push(value);
    if (values.length === count) break;
  }
  return values;
}

describe('usernameSchema', () => {
  it.each(['efsun', 'efsunyilmaz', 'efsun.yilmaz', 'a_b', 'abc', 'e2e', `a${'b'.repeat(29)}`])(
    'accepts %s',
    (value) => {
      expect(isValidUsername(value)).toBe(true);
    },
  );

  it.each([
    ['ab', 'too short'],
    [`a${'b'.repeat(30)}`, 'too long'],
    ['1efsun', 'starts with a digit'],
    ['.efsun', 'starts with a dot'],
    ['Efsun', 'uppercase'],
    ['efsun yilmaz', 'space'],
    ['efsun-yilmaz', 'hyphen'],
    ['ışık', 'non-ASCII letters'],
    ['efsun..yilmaz', 'consecutive dots'],
    ['efsun._yilmaz', 'consecutive separators'],
    ['efsun.', 'trailing dot'],
    ['efsun_', 'trailing underscore'],
  ])('rejects %s (%s)', (value) => {
    expect(isValidUsername(value)).toBe(false);
  });

  it.each([
    'admin',
    'api',
    'kesfet',
    'magazin',
    'kulupler',
    'panel',
    'giris',
    'kayit',
    'davet',
    'ara',
    'yardim',
    'tuval',
  ])('rejects the reserved name %s with USERNAME_RESERVED', (value) => {
    expect(isReservedUsername(value)).toBe(true);
    const result = usernameSchema.safeParse(value);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('USERNAME_RESERVED');
  });

  it('reserves the single-letter route names even though they are also too short', () => {
    expect(RESERVED_USERNAMES.has('m')).toBe(true);
    expect(RESERVED_USERNAMES.has('u')).toBe(true);
  });
});

describe('usernameCandidates', () => {
  it('suggests the joined name, then the dotted name, then numbered ones', () => {
    expect(take(usernameCandidates('Efsun', 'Yılmaz'), 5)).toEqual([
      'efsunyilmaz',
      'efsun.yilmaz',
      'efsunyilmaz2',
      'efsunyilmaz3',
      'efsunyilmaz4',
    ]);
  });

  it('folds Turkish letters', () => {
    expect(take(usernameCandidates('Işık', 'Çağlar'), 2)).toEqual(['isikcaglar', 'isik.caglar']);
  });

  it('only yields valid, non-reserved usernames', () => {
    for (const [first, last] of [
      ['Admin', ''],
      ['Tuval', ''],
      ['Ali', ''],
      ['42', 'Sanat'],
      ['A', 'B'],
      ['Привет', 'Мир'],
      ['', ''],
      ['Muvaffakiyetsizleştiricileştiriveremeyebilecekler', 'Soyadıuzunolanbiri'],
    ] as const) {
      for (const candidate of take(usernameCandidates(first, last), 12)) {
        expect(isValidUsername(candidate), `${first} ${last} → ${candidate}`).toBe(true);
      }
    }
  });

  it('never suggests a reserved name, moving on to numbered variants instead', () => {
    expect(take(usernameCandidates('Admin', ''), 2)).toEqual(['admin2', 'admin3']);
  });

  it('falls back to a generic base when the name has no Latin letters', () => {
    expect(take(usernameCandidates('Привет', 'Мир'), 2)).toEqual(['sanatci', 'sanatci2']);
    expect(take(usernameCandidates('', ''), 1)).toEqual(['sanatci']);
  });

  it('drops leading digits so the result starts with a letter', () => {
    expect(take(usernameCandidates('42', 'Sanat'), 1)).toEqual(['sanat']);
  });

  it('keeps numbered variants within 30 characters', () => {
    const candidates = take(usernameCandidates('a'.repeat(40), ''), 4);
    for (const candidate of candidates) expect(candidate.length).toBeLessThanOrEqual(30);
    expect(new Set(candidates).size).toBe(candidates.length);
  });
});

describe('splitName', () => {
  it.each([
    ['Efsun Yılmaz', 'Efsun', 'Yılmaz'],
    ['Ayşe Nur Öztürk', 'Ayşe Nur', 'Öztürk'],
    ['  Efsun   Yılmaz  ', 'Efsun', 'Yılmaz'],
    ['Efsun', 'Efsun', ''],
    ['', '', ''],
  ])('%s → %s / %s', (name, firstName, lastName) => {
    expect(splitName(name)).toEqual({ firstName, lastName });
  });
});
