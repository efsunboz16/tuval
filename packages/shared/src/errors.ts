/**
 * Every error code the API can return, mapped to its HTTP status.
 * Clients switch on the code; the message is for developers and logs.
 * Domain-specific codes (e.g. CLUB_INVITE_EXPIRED) are added alongside their features.
 */
export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  USERNAME_TAKEN: 409,
  USERNAME_CHANGE_TOO_SOON: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
} as const satisfies Record<string, number>;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Narrows an unknown value (e.g. a parsed response) to a known error code. */
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_STATUS, value);
}

/** The single error shape every endpoint responds with. */
export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details: Record<string, unknown>;
  };
}
