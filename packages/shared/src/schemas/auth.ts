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

// --- Form schemas -----------------------------------------------------------
// Error messages are keys; the UI translates them (apps/web/messages/tr.json → auth.errors).

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

const email = z.string().trim().min(1, 'required').pipe(z.email('invalidEmail'));
const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, 'passwordTooShort')
  .max(PASSWORD_MAX_LENGTH, 'passwordTooLong');

export const signInSchema = z.object({
  email,
  password: z.string().min(1, 'required'),
});
export type SignInInput = z.infer<typeof signInSchema>;

/** Sign-up form. The consent rules mirror `signupConsentsSchema`, which the API enforces. */
export const signUpSchema = z
  .object({
    name: z.string().trim().min(2, 'nameTooShort').max(120, 'nameTooLong'),
    email,
    password: newPassword,
    acceptTerms: z.boolean().refine((value) => value, 'mustAccept'),
    acceptPrivacy: z.boolean().refine((value) => value, 'mustAccept'),
    isMinor: z.boolean(),
    guardianConsent: z.boolean(),
  })
  .refine((value) => !value.isMinor || value.guardianConsent, {
    path: ['guardianConsent'],
    message: 'guardianRequired',
  });
export type SignUpInput = z.infer<typeof signUpSchema>;

export const requestPasswordResetSchema = z.object({ email });
export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;

export const resetPasswordSchema = z.object({ password: newPassword });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** Panel → Hesap: the current password proves it is really the owner changing it. */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'required'),
  newPassword,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const AUTH_FIELD_ERRORS = [
  'required',
  'invalidEmail',
  'passwordTooShort',
  'passwordTooLong',
  'nameTooShort',
  'nameTooLong',
  'mustAccept',
  'guardianRequired',
] as const;
export type AuthFieldError = (typeof AUTH_FIELD_ERRORS)[number];

// --- Server errors ----------------------------------------------------------
// Web and app show the same message for the same Better Auth error.

export const AUTH_ERROR_KEYS = [
  'invalidCredentials',
  'emailNotVerified',
  'emailInUse',
  'consentsRequired',
  'invalidToken',
  'tooManyRequests',
  'generic',
] as const;
export type AuthErrorKey = (typeof AUTH_ERROR_KEYS)[number];

/** Maps a Better Auth error to a message key. Unknown errors get the generic message. */
export function authErrorKey(
  error: { code?: string | undefined; status?: number } | null,
): AuthErrorKey {
  if (error?.status === 429) return 'tooManyRequests';
  switch (error?.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
    case 'INVALID_EMAIL':
    case 'INVALID_PASSWORD':
      return 'invalidCredentials';
    case 'EMAIL_NOT_VERIFIED':
      return 'emailNotVerified';
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'emailInUse';
    case 'CONSENTS_REQUIRED':
      return 'consentsRequired';
    case 'INVALID_TOKEN':
    case 'TOKEN_EXPIRED':
      return 'invalidToken';
    default:
      return 'generic';
  }
}
