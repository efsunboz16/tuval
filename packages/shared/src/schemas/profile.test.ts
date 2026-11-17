import { describe, expect, it } from 'vitest';

import { onboardingInputFrom, welcomeFormSchema, type WelcomeFormValues } from './profile';

const base: WelcomeFormValues = {
  username: 'efsunyilmaz',
  title: '',
  wall: 'gesso',
  needsConsents: false,
  acceptTerms: false,
  acceptPrivacy: false,
  isMinor: false,
  guardianConsent: false,
};

function messages(values: WelcomeFormValues) {
  const result = welcomeFormSchema.safeParse(values);
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.'), issue.message]));
}

describe('welcomeFormSchema', () => {
  it('lowercases the username the Turkish way before validating', () => {
    // A plain toLowerCase() would turn İ into "i̇" (i + combining dot) and fail the pattern.
    const parsed = welcomeFormSchema.parse({ ...base, username: '  İlker.Ece ' });
    expect(parsed.username).toBe('ilker.ece');
  });

  it('reports invalid and reserved usernames with their codes', () => {
    expect(messages({ ...base, username: '9abc' })).toEqual({ username: 'USERNAME_INVALID' });
    expect(messages({ ...base, username: 'admin' })).toEqual({ username: 'USERNAME_RESERVED' });
  });

  it('does not ask for declarations that are already on record', () => {
    expect(messages(base)).toEqual({});
  });

  it('asks for terms, privacy and, for minors, guardian consent when they are pending', () => {
    expect(messages({ ...base, needsConsents: true, isMinor: true })).toEqual({
      acceptTerms: 'mustAccept',
      acceptPrivacy: 'mustAccept',
      guardianConsent: 'guardianRequired',
    });
  });

  it('limits the title length', () => {
    expect(messages({ ...base, title: 'x'.repeat(81) })).toEqual({ title: 'TITLE_TOO_LONG' });
  });
});

describe('onboardingInputFrom', () => {
  it('sends no declarations when none are pending, and clears an empty title', () => {
    expect(onboardingInputFrom(welcomeFormSchema.parse({ ...base, title: '  ' }))).toEqual({
      username: 'efsunyilmaz',
      title: null,
      wall: 'gesso',
    });
  });

  it('sends the declarations of a pending account', () => {
    const form = welcomeFormSchema.parse({
      ...base,
      title: 'Ressam',
      wall: 'viridyan',
      needsConsents: true,
      acceptTerms: true,
      acceptPrivacy: true,
      isMinor: true,
      guardianConsent: true,
    });
    expect(onboardingInputFrom(form)).toEqual({
      username: 'efsunyilmaz',
      title: 'Ressam',
      wall: 'viridyan',
      consents: { acceptTerms: true, acceptPrivacy: true, isMinor: true, guardianConsent: true },
    });
  });
});
