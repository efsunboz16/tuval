import { z } from 'zod';

export const CONSENT_TYPES = [
  'terms',
  'privacy',
  'kvkk_explicit',
  'guardian',
  'marketing',
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

/** Version of the legal texts a consent refers to. Bump when the texts change (ROADMAP 10.5). */
export const CONSENT_VERSION = '2026-11';

/**
 * Declarations collected when an account is created (sign-up form) or, for
 * Google sign-ups, on the welcome step. Terms and the privacy notice are mandatory;
 * a minor must also declare guardian consent.
 */
export const signupConsentsSchema = z
  .object({
    acceptTerms: z.literal(true),
    acceptPrivacy: z.literal(true),
    isMinor: z.boolean().default(false),
    guardianConsent: z.boolean().optional(),
  })
  .refine((value) => !value.isMinor || value.guardianConsent === true, {
    path: ['guardianConsent'],
    message: 'GUARDIAN_CONSENT_REQUIRED',
  });

export type SignupConsents = z.infer<typeof signupConsentsSchema>;

/** The consent rows a set of declarations produces. */
export function consentTypesFor(consents: SignupConsents): ConsentType[] {
  return ['terms', 'privacy', ...(consents.isMinor ? (['guardian'] as const) : [])];
}
