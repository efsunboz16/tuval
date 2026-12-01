import { z } from 'zod';

// In-app notifications (ROADMAP 6.8, ARCHITECTURE.md §5.8). Each carries what its line
// needs to be shown (names, titles, addresses) as they were when it was written, so the
// list needs no lookups; a link whose target is gone since leads to a "not found" page.

export const NOTIFICATION_TYPES = [
  'club.post_published',
  'club.join_requested',
  'competition.deadline_soon',
  'competition.results',
  'live_event.results',
  'invite.accepted',
  'artwork.processed',
  'artwork.failed',
  'report.resolved',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

const club = { clubSlug: z.string(), clubName: z.string() };
const person = { name: z.string(), username: z.string() };

/** The payload of each type. */
export const notificationPayloadSchemas = {
  'club.post_published': z.object({ ...club, postSlug: z.string(), postTitle: z.string() }),
  'club.join_requested': z.object({ ...club, ...person }),
  'competition.deadline_soon': z.object({
    ...club,
    competitionSlug: z.string(),
    competitionTitle: z.string(),
    deadline: z.iso.datetime(),
    /** The person has entered already (a reminder), or may still enter (an invitation). */
    entered: z.boolean(),
  }),
  'competition.results': z.object({
    ...club,
    competitionSlug: z.string(),
    competitionTitle: z.string(),
    /** The person's own placing; null when their entry was not placed. */
    award: z.string().nullable(),
  }),
  'live_event.results': z.object({
    ...club,
    eventSlug: z.string(),
    eventTitle: z.string(),
    /** The person's own place when among the first five (ROADMAP 11.5); null otherwise. */
    rank: z.number().int().nullable(),
  }),
  'invite.accepted': z.object({ ...club, ...person }),
  'artwork.processed': z.object({
    artworkTitle: z.string(),
    artworkSlug: z.string(),
    username: z.string(),
  }),
  'artwork.failed': z.object({ artworkTitle: z.string() }),
  'report.resolved': z.object({ outcome: z.enum(['resolved', 'rejected']) }),
} as const satisfies Record<NotificationType, z.ZodType>;

export type NotificationPayload<T extends NotificationType> = z.infer<
  (typeof notificationPayloadSchemas)[T]
>;

/** One type's shape in the list. */
const variant = <T extends NotificationType>(type: T) =>
  z.object({
    id: z.uuid(),
    type: z.literal(type),
    payload: notificationPayloadSchemas[type],
    read: z.boolean(),
    createdAt: z.iso.datetime(),
  });

/** A notification in the list, its payload typed by its type. */
export const notificationSchema = z.discriminatedUnion('type', [
  variant('club.post_published'),
  variant('club.join_requested'),
  variant('competition.deadline_soon'),
  variant('competition.results'),
  variant('live_event.results'),
  variant('invite.accepted'),
  variant('artwork.processed'),
  variant('artwork.failed'),
  variant('report.resolved'),
]);
export type Notification = z.infer<typeof notificationSchema>;

export const NOTIFICATIONS_PAGE_SIZE = 20;

/** GET /notifications */
export const notificationsQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(NOTIFICATIONS_PAGE_SIZE),
});
export type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;

export const notificationsPageSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: z.string().nullable(),
  unreadCount: z.number().int().min(0),
});

/** POST /notifications/read: these, or all of them. */
export const readNotificationsSchema = z.union([
  z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);
export type ReadNotificationsInput = z.infer<typeof readNotificationsSchema>;

export const unreadCountSchema = z.object({ unreadCount: z.number().int().min(0) });
