interface PgErrorLike {
  code?: unknown;
  constraint?: unknown;
  cause?: unknown;
}

/** Drizzle wraps driver errors; the Postgres error is somewhere down the `cause` chain. */
function findPgError(error: unknown): PgErrorLike | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
    const candidate = current as PgErrorLike;
    if (typeof candidate.code === 'string') return candidate;
    current = candidate.cause;
  }
  return undefined;
}

/**
 * Name of the violated unique constraint, or undefined when the error is something else.
 * Lets callers treat "already taken" as a normal outcome instead of a failure.
 */
export function uniqueViolation(error: unknown): string | undefined {
  const pgError = findPgError(error);
  if (pgError?.code !== '23505') return undefined;
  return typeof pgError.constraint === 'string' ? pgError.constraint : '';
}
