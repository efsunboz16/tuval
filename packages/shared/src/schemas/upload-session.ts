import { z } from 'zod';

import { ARTWORK_STATUSES } from './artwork';

// The QR upload bridge (ROADMAP 7.1, ARCHITECTURE.md §5.5, §8.2): the web opens a session
// and shows its token as a QR code; the phone, signed in to the same account, claims it
// and uploads works for it; the web follows the session until they are ready.

export const UPLOAD_SESSION_STATUSES = [
  'pending',
  'claimed',
  'completed',
  'expired',
  'cancelled',
] as const;
export type UploadSessionStatus = (typeof UPLOAD_SESSION_STATUSES)[number];

/** Unclaimed sessions live this long; a claim gives the phone this long to finish. */
export const UPLOAD_SESSION_TTL_MS = 10 * 60 * 1000;
export const UPLOAD_SESSION_CLAIMED_TTL_MS = 30 * 60 * 1000;
/** Open (pending or claimed) sessions per person; a new one closes the oldest. */
export const UPLOAD_SESSIONS_OPEN_MAX = 3;
/** How often the web asks for the session's state. */
export const UPLOAD_SESSION_POLL_MS = 2000;
/** Works one session takes. */
export const UPLOAD_SESSION_ARTWORKS_MAX = 50;

/** 256 random bits, base64url: 43 characters. */
export const uploadSessionTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Response of POST /upload-sessions. The token is only in `qrUrl`. */
export const newUploadSessionSchema = z.object({
  id: z.uuid(),
  qrUrl: z.url(),
  expiresAt: z.iso.datetime(),
});
export type NewUploadSession = z.infer<typeof newUploadSessionSchema>;

/** GET /upload-sessions/:id: what the web shows while the phone works. */
export const uploadSessionSchema = z.object({
  id: z.uuid(),
  status: z.enum(UPLOAD_SESSION_STATUSES),
  expiresAt: z.iso.datetime(),
  claimedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  /** Works uploaded for it, in the order they came. */
  artworks: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      slug: z.string(),
      status: z.enum(ARTWORK_STATUSES),
    }),
  ),
});
export type UploadSession = z.infer<typeof uploadSessionSchema>;

/** POST /upload-sessions/claim */
export const claimUploadSessionSchema = z.object({ token: uploadSessionTokenSchema });
export type ClaimUploadSessionInput = z.infer<typeof claimUploadSessionSchema>;

/** Response of the claim: the session the phone now uploads for. */
export const claimedUploadSessionSchema = z.object({
  id: z.uuid(),
  status: z.literal('claimed'),
  expiresAt: z.iso.datetime(),
});
export type ClaimedUploadSession = z.infer<typeof claimedUploadSessionSchema>;

/** POST /upload-sessions/:id/complete */
export const completeUploadSessionSchema = z.object({
  artworkIds: z.array(z.uuid()).max(UPLOAD_SESSION_ARTWORKS_MAX),
});
export type CompleteUploadSessionInput = z.infer<typeof completeUploadSessionSchema>;
