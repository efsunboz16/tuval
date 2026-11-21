import { describe, expect, it } from 'vitest';

import { format, splitLink, t } from './index';

describe('messages', () => {
  it('fills placeholders and leaves unknown ones', () => {
    expect(format('Hoş geldin, {name}', { name: 'Ada' })).toBe('Hoş geldin, Ada');
    expect(format('/@{username} {x}', { username: 'ada' })).toBe('/@ada {x}');
    expect(t('auth.fields.passwordHint', { min: 8 })).toBe('En az 8 karakter.');
  });

  it('splits a consent label around its link', () => {
    expect(splitLink(t('auth.signUp.acceptTerms'))).toEqual({
      before: '',
      link: 'Kullanım şartlarını',
      after: ' kabul ediyorum.',
    });
    expect(splitLink('bağlantısız')).toEqual({ before: 'bağlantısız', link: '', after: '' });
  });

  it('throws for a key that is not a message', () => {
    expect(() => t('auth.fields' as never)).toThrow('Missing message');
  });
});
