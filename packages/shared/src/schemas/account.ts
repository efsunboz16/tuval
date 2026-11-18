import { z } from 'zod';

import { USER_STATUSES } from '../permissions';

/** A deletion request can be taken back for this many days; then the account is erased. */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;

/** POST /me/delete: the username, typed again, confirms the request. */
export const accountDeletionRequestSchema = z.object({
  username: z.string().trim().min(1).max(64),
});
export type AccountDeletionRequest = z.infer<typeof accountDeletionRequestSchema>;

/** Response of POST /me/delete and POST /me/delete/cancel. */
export const accountDeletionStateSchema = z.object({
  status: z.enum(USER_STATUSES),
  /** When the account will be erased; null when no deletion is pending. */
  deletesAt: z.iso.datetime().nullable(),
});
export type AccountDeletionState = z.infer<typeof accountDeletionStateSchema>;
