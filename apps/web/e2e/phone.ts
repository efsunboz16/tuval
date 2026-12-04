import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, type Page, type Request, type Response } from '@playwright/test';

// Stands in for the mobile app on the QR bridge (ARCHITECTURE.md §8.2) until there is one:
// the calls it makes, in its order, with the account signed in on `page`; and the web's
// side of opening the dialog. The API's own
// contract test (apps/api upload-sessions/contract.test.ts) checks the same calls' shapes.

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');
const bytes = readFileSync(IMAGE);
// A PNG's size sits in its IHDR chunk, right after the signature.
const file = {
  mime: 'image/png',
  bytes: bytes.length,
  width: bytes.readUInt32BE(16),
  height: bytes.readUInt32BE(20),
  sha256: createHash('sha256').update(bytes).digest('hex'),
};

export interface OpenedSession {
  id: string;
  qrUrl: string;
}

/**
 * The web side: clicks `trigger`, picks the app in the dialog and returns the session the
 * dialog shows. The dev server's Strict Mode mounts the panel twice and the first session
 * is cancelled at once, so the one kept is the last one asked for.
 */
export async function openDialog(
  page: Page,
  trigger: ReturnType<Page['getByRole']>,
): Promise<OpenedSession> {
  const opened: Promise<Response>[] = [];
  const watch = (req: Request) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/v1/upload-sessions')) {
      opened.push(req.response().then((res) => res!));
    }
  };
  page.on('request', watch);
  await trigger.click();
  // The dialog asks first: this device, or the phone's app (ROADMAP 12.1).
  const dialog = page.getByRole('dialog', { name: 'Eser ekle' });
  await dialog.getByRole('button', { name: /^Uygulamayla ekle/ }).click();
  await expect(dialog.getByRole('status')).toBeVisible();
  page.off('request', watch);
  const res = await opened.at(-1)!;
  expect(res.status()).toBe(201);
  return (await res.json()) as OpenedSession;
}

export const tokenOf = (session: OpenedSession) => session.qrUrl.split('/').at(-1) ?? '';

interface DraftTicket {
  artwork: { id: string };
  upload: { url: string; method: string; headers: Record<string, string> };
}

/** The phone, signed in as the account on `page`, for the session the dialog opened. */
export function phoneFor(page: Page, session: OpenedSession) {
  const headers = () => ({ origin: new URL(page.url()).origin });

  return {
    /** Reads the code: the response, for tests that expect a refusal. */
    claim: () =>
      page.request.post('/api/v1/upload-sessions/claim', {
        headers: headers(),
        data: { token: tokenOf(session) },
      }),

    /** Drafts a work for the session; returns its id and ticket. */
    async draft(title: string) {
      const res = await page.request.post('/api/v1/artworks/drafts', {
        headers: headers(),
        data: { title, medium: 'suluboya', file, uploadSessionId: session.id },
      });
      expect(res.status()).toBe(201);
      return (await res.json()) as DraftTicket;
    },

    /** Puts the file where the ticket says and completes the work. */
    async upload(ticket: DraftTicket) {
      const put = await page.request.fetch(ticket.upload.url, {
        method: ticket.upload.method,
        headers: ticket.upload.headers,
        data: bytes,
      });
      expect(put.ok()).toBe(true);
      const done = await page.request.post(`/api/v1/artworks/${ticket.artwork.id}/complete`, {
        headers: headers(),
      });
      expect(done.ok()).toBe(true);
    },

    /** Closes the session with the works it uploaded. */
    async complete(artworkIds: string[]) {
      const res = await page.request.post(`/api/v1/upload-sessions/${session.id}/complete`, {
        headers: headers(),
        data: { artworkIds },
      });
      expect(res.status()).toBe(200);
    },
  };
}
