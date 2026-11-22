import { notificationAppPath, notificationSchema, type Notification } from '@tuval/shared';

import type { PushMessage } from '../modules/push/expo';
import {
  activeTokensOf,
  claimUnpushed,
  disableTokens,
  skipStaleNotifications,
} from '../modules/push/repository';
import { pushTextOf } from '../modules/push/text';
import type { JobHandler } from './context';

/** Pushes go out for notifications at most this old. */
export const PUSH_MAX_AGE_MS = 10 * 60_000;
/** Notifications taken a run; a busy minute's rest waits for the next one. */
export const PUSH_BATCH = 1000;

/**
 * `notifications.send-push`, every minute (ROADMAP 8.8): the notifications written since
 * the last run go to their people's devices as pushes. Producers only write the in-app
 * notification (`modules/notifications/notify.ts`); this job is the one place pushes are
 * sent, so a slow or failing push service never touches the change that caused them.
 */
export const sendPushes: JobHandler<'notifications.send-push'> = async (deps) => {
  const { db, logger, push } = deps;
  if (!push) return;
  const now = deps.now?.() ?? new Date();
  await skipStaleNotifications(db, new Date(now.getTime() - PUSH_MAX_AGE_MS), now);
  const rows = await claimUnpushed(db, now, PUSH_BATCH);
  if (rows.length === 0) return;

  const tokens = await activeTokensOf(db, [...new Set(rows.map((row) => row.userId))]);
  const byUser = new Map<string, string[]>();
  for (const { userId, token } of tokens)
    byUser.set(userId, [...(byUser.get(userId) ?? []), token]);
  const messages: PushMessage[] = [];
  for (const row of rows) {
    const parsed = notificationSchema.safeParse({
      id: row.id,
      type: row.type,
      payload: row.payload,
      read: row.readAt !== null,
      createdAt: row.createdAt.toISOString(),
    });
    if (!parsed.success) continue;
    const notification: Notification = parsed.data;
    const text = pushTextOf(notification);
    const data = { notificationId: notification.id, path: notificationAppPath(notification) };
    for (const token of byUser.get(row.userId) ?? []) {
      messages.push({ to: token, ...text, data });
    }
  }
  if (messages.length === 0) return;

  try {
    const tickets = await push.send(messages);
    const gone = messages.filter((_, index) => {
      const ticket = tickets[index];
      return ticket?.status === 'error' && ticket.gone;
    });
    await disableTokens(
      db,
      gone.map((message) => message.to),
      now,
    );
    logger.info({ sent: messages.length, gone: gone.length }, 'notifications.send-push');
  } catch (error) {
    // The rows stay marked: a push is lost rather than sent twice.
    logger.error({ err: error, messages: messages.length }, 'pushes not sent');
  }
};
