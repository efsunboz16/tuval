import { z } from 'zod';

/** Profile images the owner can upload from the web as well as the app (ARCHITECTURE.md §7). */
export const PROFILE_MEDIA_PURPOSES = ['avatar', 'cover'] as const;
export type ProfileMediaPurpose = (typeof PROFILE_MEDIA_PURPOSES)[number];

/** What the browser may send; anything else is turned away before an upload URL exists. */
export const PROFILE_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ProfileMediaType = (typeof PROFILE_MEDIA_TYPES)[number];

export const PROFILE_MEDIA_MAX_BYTES = 10 * 1024 * 1024;

/** POST /me/media/upload-url */
export const mediaUploadRequestSchema = z.object({
  purpose: z.enum(PROFILE_MEDIA_PURPOSES),
  mime: z.enum(PROFILE_MEDIA_TYPES),
  bytes: z.number().int().min(1).max(PROFILE_MEDIA_MAX_BYTES),
});
export type MediaUploadRequest = z.infer<typeof mediaUploadRequestSchema>;

/** A one-off presigned PUT. The listed headers must be sent exactly as given. */
export const mediaUploadTicketSchema = z.object({
  key: z.string(),
  url: z.url(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type MediaUploadTicket = z.infer<typeof mediaUploadTicketSchema>;

/** POST /me/media/complete: the key handed out by upload-url, once the PUT has finished. */
export const mediaCompleteSchema = z.object({
  purpose: z.enum(PROFILE_MEDIA_PURPOSES),
  key: z.string().min(1).max(200),
});
export type MediaCompleteInput = z.infer<typeof mediaCompleteSchema>;

/** A club's logo and cover, uploaded by its admins and owner (ROADMAP 6.2). */
export const CLUB_MEDIA_PURPOSES = ['logo', 'cover'] as const;
export type ClubMediaPurpose = (typeof CLUB_MEDIA_PURPOSES)[number];

/** POST /clubs/:slug/media/upload-url: same types and size as profile images. */
export const clubMediaUploadRequestSchema = z.object({
  purpose: z.enum(CLUB_MEDIA_PURPOSES),
  mime: z.enum(PROFILE_MEDIA_TYPES),
  bytes: z.number().int().min(1).max(PROFILE_MEDIA_MAX_BYTES),
});
export type ClubMediaUploadRequest = z.infer<typeof clubMediaUploadRequestSchema>;

/** POST /clubs/:slug/media/complete */
export const clubMediaCompleteSchema = z.object({
  purpose: z.enum(CLUB_MEDIA_PURPOSES),
  key: z.string().min(1).max(200),
});
export type ClubMediaCompleteInput = z.infer<typeof clubMediaCompleteSchema>;
