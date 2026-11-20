import { z } from 'zod';

import { clubSummarySchema } from './club';

// Asking to join a club, and its admins' answer (ARCHITECTURE.md §5.6, §7; ROADMAP 6.4).

export const JOIN_REQUEST_MESSAGE_MAX = 500;

/**
 * POST /clubs/:slug/join-requests. In an `open` club this joins at once; in a `request`
 * club it waits for an admin.
 */
export const createJoinRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .max(JOIN_REQUEST_MESSAGE_MAX)
    .nullable()
    .optional()
    .transform((value) => (value ? value : null)),
});
export type CreateJoinRequestInput = z.input<typeof createJoinRequestSchema>;

export const joinOutcomeSchema = z.object({
  /** `joined`: a member now (open club). `pending`: waits for the club's admins. */
  status: z.enum(['joined', 'pending']),
  club: clubSummarySchema.pick({ slug: true }),
});
export type JoinOutcome = z.infer<typeof joinOutcomeSchema>;

/** A waiting request as the club's admins see it. Never an email. */
export const joinRequestSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  title: z.string().nullable(),
  avatarUrl: z.url().nullable(),
  message: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

/** GET /clubs/:slug/join-requests: waiting ones, oldest first. */
export const joinRequestsSchema = z.object({ items: z.array(joinRequestSchema) });
export type JoinRequests = z.infer<typeof joinRequestsSchema>;

/** PATCH /clubs/:slug/join-requests/:id */
export const reviewJoinRequestSchema = z.object({ decision: z.enum(['approve', 'reject']) });
export type ReviewJoinRequestInput = z.infer<typeof reviewJoinRequestSchema>;
