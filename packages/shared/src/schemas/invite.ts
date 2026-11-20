import { z } from 'zod';

import { CLUB_ROLES } from '../permissions';
import { clubSummarySchema } from './club';

// Club invite links (ARCHITECTURE.md §5.6, §8.4; ROADMAP 6.3).

/** The roles an invite can give: running the club is handed out one person at a time. */
export const INVITE_ROLES = ['member', 'editor'] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

/** How long a new link works, in days; null for until revoked. */
export const INVITE_DURATIONS = [1, 7, 30] as const;
export type InviteDuration = (typeof INVITE_DURATIONS)[number];

export const INVITE_LABEL_MAX = 80;
export const INVITE_MAX_USES_MAX = 1000;

/** Base62, 128 random bits: 22 characters. */
export const INVITE_TOKEN_PATTERN = /^[0-9A-Za-z]{22}$/;
export const inviteTokenSchema = z.string().regex(INVITE_TOKEN_PATTERN);

/** What a link can still do: only `active` lets anyone join. */
export const INVITE_STATES = ['active', 'expired', 'exhausted', 'revoked'] as const;
export type InviteState = (typeof INVITE_STATES)[number];

/** POST /clubs/:slug/invites */
export const createClubInviteSchema = z.object({
  /** For the club's own records, e.g. "2026 Güz dönemi"; members never see it. */
  label: z
    .string()
    .trim()
    .max(INVITE_LABEL_MAX)
    .nullable()
    .optional()
    .transform((value) => (value ? value : null)),
  grantsRole: z.enum(INVITE_ROLES).default('member'),
  expiresInDays: z
    .union(INVITE_DURATIONS.map((days) => z.literal(days)))
    .nullable()
    .default(7),
  /** null: no limit. */
  maxUses: z.number().int().min(1).max(INVITE_MAX_USES_MAX).nullable().default(null),
});
export type CreateClubInviteInput = z.input<typeof createClubInviteSchema>;

/** An invite as the club's admins see it; the token is shown again so it can be copied. */
export const clubInviteSchema = z.object({
  id: z.uuid(),
  token: inviteTokenSchema,
  label: z.string().nullable(),
  grantsRole: z.enum(INVITE_ROLES),
  maxUses: z.number().int().nullable(),
  useCount: z.number().int().min(0),
  expiresAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  state: z.enum(INVITE_STATES),
});
export type ClubInvite = z.infer<typeof clubInviteSchema>;

/** GET /clubs/:slug/invites: newest first. */
export const clubInvitesSchema = z.object({ items: z.array(clubInviteSchema) });
export type ClubInvites = z.infer<typeof clubInvitesSchema>;

/** GET /invites/:token: what anyone holding the link may see before joining. */
export const invitePreviewSchema = z.object({
  club: clubSummarySchema,
  grantsRole: z.enum(INVITE_ROLES),
  state: z.enum(INVITE_STATES),
  /** The signed-in viewer's role in the club; null for visitors and outsiders. */
  viewer: z.object({ role: z.enum(CLUB_ROLES).nullable() }),
});
export type InvitePreview = z.infer<typeof invitePreviewSchema>;

/** POST /invites/:token/accept */
export const inviteAcceptedSchema = z.object({
  slug: z.string(),
  role: z.enum(INVITE_ROLES),
});
export type InviteAccepted = z.infer<typeof inviteAcceptedSchema>;
