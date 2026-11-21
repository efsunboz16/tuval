import type { ErrorBody } from '@tuval/shared';

/** The error code of a failed API response, or null when the body is not one. */
export async function errorCodeOf(res: Response): Promise<string | null> {
  try {
    return ((await res.json()) as ErrorBody).error.code;
  } catch {
    return null;
  }
}
