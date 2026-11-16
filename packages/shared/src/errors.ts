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
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
} as const satisfies Record<string, number>;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** The single error shape every endpoint responds with. */
export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details: Record<string, unknown>;
  };
}
