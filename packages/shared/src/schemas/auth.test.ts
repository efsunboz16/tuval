import { describe, expect, it } from 'vitest';

import { authErrorKey } from './auth';

describe('authErrorKey', () => {
  it('names the known Better Auth errors', () => {
    expect(authErrorKey({ code: 'INVALID_EMAIL_OR_PASSWORD' })).toBe('invalidCredentials');
    expect(authErrorKey({ code: 'EMAIL_NOT_VERIFIED' })).toBe('emailNotVerified');
    expect(authErrorKey({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' })).toBe('emailInUse');
    expect(authErrorKey({ code: 'CONSENTS_REQUIRED' })).toBe('consentsRequired');
    expect(authErrorKey({ code: 'TOKEN_EXPIRED' })).toBe('invalidToken');
  });

  it('puts rate limiting before the code, and falls back to the generic message', () => {
    expect(authErrorKey({ code: 'INVALID_EMAIL_OR_PASSWORD', status: 429 })).toBe(
      'tooManyRequests',
    );
    expect(authErrorKey({ code: 'SOMETHING_NEW' })).toBe('generic');
    expect(authErrorKey(null)).toBe('generic');
  });
});
