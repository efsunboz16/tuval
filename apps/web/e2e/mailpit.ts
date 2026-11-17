import { expect, type APIRequestContext } from '@playwright/test';

const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';

interface MailpitMessage {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}

/** Waits for a message to `address` with the given subject and returns the first link in its text. */
export async function linkFromEmail(
  request: APIRequestContext,
  address: string,
  subject: string,
): Promise<string> {
  let link = '';

  await expect(async () => {
    const list = await request.get(`${MAILPIT_URL}/api/v1/search`, {
      params: { query: `to:${address} subject:"${subject}"` },
    });
    const { messages } = (await list.json()) as { messages: MailpitMessage[] };
    const message = messages[0];
    expect(message, `email "${subject}" to ${address}`).toBeDefined();

    const detail = await request.get(`${MAILPIT_URL}/api/v1/message/${message?.ID ?? ''}`);
    const { Text } = (await detail.json()) as { Text: string };
    link = /https?:\/\/\S+/.exec(Text)?.[0] ?? '';
    expect(link).not.toBe('');
  }).toPass({ timeout: 15_000 });

  return link;
}

export function uniqueEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}
