import type { PushData } from '@tuval/shared';

import type { Logger } from '../../lib/logger';

/**
 * Sending through Expo's push service (ROADMAP 8.8; free, ARCHITECTURE.md §3). Expo hands
 * Android pushes to FCM and iOS ones to APNs with the credentials kept in EAS, so the API
 * needs no Google or Apple keys; an Expo access token is optional (push security setting).
 */

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: PushData;
}

export type PushTicket =
  | { status: 'ok' }
  /** `gone`: the device no longer takes pushes (uninstalled, token expired). */
  | { status: 'error'; gone: boolean };

export interface PushSender {
  /** One ticket per message, in order. Throws when the service could not be reached. */
  send(messages: PushMessage[]): Promise<PushTicket[]>;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo takes at most 100 messages a request. */
export const EXPO_BATCH = 100;

interface ExpoTicket {
  status?: string;
  details?: { error?: string };
}

export function createExpoPushSender({
  accessToken,
  logger,
  fetch: request = fetch,
}: {
  accessToken?: string | undefined;
  logger: Logger;
  fetch?: typeof fetch;
}): PushSender {
  return {
    async send(messages) {
      const tickets: PushTicket[] = [];
      for (let start = 0; start < messages.length; start += EXPO_BATCH) {
        const batch = messages.slice(start, start + EXPO_BATCH);
        const res = await request(EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify(
            batch.map((message) => ({
              ...message,
              sound: 'default',
              priority: 'high',
              channelId: 'default',
            })),
          ),
        });
        if (!res.ok) throw new Error(`Expo push answered ${res.status}`);
        const body = (await res.json()) as { data?: ExpoTicket[] };
        batch.forEach((_, index) => {
          const ticket = body.data?.[index];
          if (ticket?.status === 'ok') {
            tickets.push({ status: 'ok' });
            return;
          }
          const error = ticket?.details?.error;
          if (error && error !== 'DeviceNotRegistered') {
            logger.warn({ error }, 'push not accepted');
          }
          tickets.push({ status: 'error', gone: error === 'DeviceNotRegistered' });
        });
      }
      return tickets;
    },
  };
}
