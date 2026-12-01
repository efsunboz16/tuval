import { z } from 'zod';

// Push notifications (ROADMAP 8.8, ARCHITECTURE.md §5.8). The phone registers its Expo push
// token while notifications are on for that device and removes it when they are turned off
// or the person signs out. Pushes carry the same events as the in-app notifications.

export const PUSH_PLATFORMS = ['android', 'ios'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

/** An Expo push token: `ExponentPushToken[…]` (or the older `ExpoPushToken[…]`). */
export const expoPushTokenSchema = z
  .string()
  .max(200)
  .regex(/^Expo(nent)?PushToken\[[^\]]+\]$/);

/** PUT /me/push-tokens */
export const registerPushTokenSchema = z.object({
  token: expoPushTokenSchema,
  platform: z.enum(PUSH_PLATFORMS),
});
export type RegisterPushTokenInput = z.infer<typeof registerPushTokenSchema>;

/** DELETE /me/push-tokens */
export const removePushTokenSchema = z.object({ token: expoPushTokenSchema });
export type RemovePushTokenInput = z.infer<typeof removePushTokenSchema>;

/**
 * What a push carries besides its words: the notification it shows (if kept) and the app address
 * it opens (`tuval://…` path without the scheme, e.g. `kulupler/islak-kagit`); null opens
 * the notification list.
 */
export const pushDataSchema = z.object({
  /** null for a push that is not kept as a notification (a live event's vote, 11.4). */
  notificationId: z.uuid().nullable(),
  path: z.string().max(500).nullable(),
  /** The live event it is about: no banner while that event's screen is open. */
  liveEventId: z.uuid().optional(),
});
export type PushData = z.infer<typeof pushDataSchema>;
