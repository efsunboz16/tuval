import {
  artworkDraftTicketSchema,
  digitizationStateSchema,
  fallbackOfStatus,
  ownArtworkSchema,
  type ArtworkDraftBody,
  type DigitizationState,
  type DigitizeCorners,
  type FallbackReason,
  type OwnArtwork,
} from '@tuval/shared';

import { api } from '@/lib/api';
import { errorCodeOf } from '@/lib/api-error';
import type { PreparedImage } from '@/lib/event-photo';
import { putToStorage, StoragePutFailed } from '@/lib/storage-put';

/**
 * Adding a work from the browser (ROADMAP 12.1), the app's calls (8.4, 9.4): the raw photo
 * as a draft, its PUT to storage, the server's digitization runs, and accepting one. When
 * the server cannot digitize, the photo can go as it is: a plain draft, PUT and complete.
 */

/** Why a step stopped; the page says each (`webUpload.problem`). */
export type UploadProblem = FallbackReason | 'suspended' | 'consent' | 'tooMany';

export class UploadFailure extends Error {
  constructor(readonly problem: UploadProblem) {
    super(`artwork upload stopped: ${problem}`);
    this.name = 'UploadFailure';
  }
}

async function refused(res: Response): Promise<UploadFailure> {
  const code = await errorCodeOf(res);
  if (code === 'PUBLIC_CONSENT_REQUIRED') return new UploadFailure('consent');
  if (res.status === 403) return new UploadFailure('suspended');
  if (res.status === 429) return new UploadFailure('tooMany');
  return new UploadFailure(fallbackOfStatus(res.status, code));
}

/** fetch throws when there is no connection: "offline", whatever the request was. */
async function call(request: () => Promise<Response>): Promise<Response> {
  try {
    return await request();
  } catch {
    throw new UploadFailure('offline');
  }
}

async function put(
  target: { url: string; headers: Record<string, string> },
  frame: PreparedImage,
  onProgress: (share: number) => void,
) {
  try {
    await putToStorage(target, frame.blob, (sent) =>
      onProgress(Math.min(1, sent / frame.blob.size)),
    );
  } catch (error) {
    throw new UploadFailure(
      error instanceof StoragePutFailed && error.offline ? 'offline' : 'failed',
    );
  }
}

export type LabelDraft = Omit<ArtworkDraftBody, 'file' | 'source' | 'extraFrames'>;

/** Opens a raw draft for the photo and puts it in storage; the server digitizes it next. */
export async function sendRawPhoto(
  label: LabelDraft,
  frame: PreparedImage,
  onProgress: (share: number) => void,
): Promise<string> {
  const res = await call(() =>
    api.artworks.drafts.$post({ json: { ...label, source: 'raw', file: frame.file } }),
  );
  if (res.status !== 201) throw await refused(res);
  const ticket = artworkDraftTicketSchema.parse(await res.json());
  try {
    await put(ticket.upload, frame, onProgress);
  } catch (error) {
    abandon(ticket.artwork.id);
    throw error;
  }
  return ticket.artwork.id;
}

export async function startRun(
  artworkId: string,
  input: {
    corners: DigitizeCorners | null;
    enhance: boolean;
    /** The live camera's corners at the shot (ROADMAP 12.2); the server weighs them. */
    suggestedCorners: DigitizeCorners | null;
  },
): Promise<DigitizationState> {
  const res = await call(() =>
    api.artworks[':id'].digitize.$post({
      param: { id: artworkId },
      json: input,
    }),
  );
  if (res.status !== 202) throw await refused(res);
  return digitizationStateSchema.parse(await res.json());
}

export async function getRun(artworkId: string): Promise<DigitizationState> {
  const res = await call(() =>
    api.me.artworks[':id'].digitization.$get({ param: { id: artworkId } }),
  );
  if (res.status !== 200) throw await refused(res);
  return digitizationStateSchema.parse(await res.json());
}

export async function acceptRun(
  artworkId: string,
  run: number,
  quarterTurns: number,
): Promise<OwnArtwork> {
  const res = await call(() =>
    api.artworks[':id'].digitization.accept.$post({
      param: { id: artworkId },
      json: { run, quarterTurns },
    }),
  );
  if (res.status !== 200) throw await refused(res);
  return ownArtworkSchema.parse(await res.json());
}

/**
 * The photo as it is, without the server's correction: a plain draft, its PUT and complete.
 * For when the server cannot digitize (or the artist's photo is already a flat scan).
 */
export async function sendAsIs(
  label: LabelDraft,
  frame: PreparedImage,
  onProgress: (share: number) => void,
): Promise<OwnArtwork> {
  const res = await call(() =>
    api.artworks.drafts.$post({ json: { ...label, source: 'digitized', file: frame.file } }),
  );
  if (res.status !== 201) throw await refused(res);
  const ticket = artworkDraftTicketSchema.parse(await res.json());
  await put(ticket.upload, frame, onProgress);
  const done = await call(() =>
    api.artworks[':id'].complete.$post({ param: { id: ticket.artwork.id } }),
  );
  if (done.status !== 200) throw await refused(done);
  return ownArtworkSchema.parse(await done.json());
}

/** One of my works as it is now, to follow it while it is processed. */
export async function getOwnArtwork(artworkId: string): Promise<OwnArtwork | null> {
  const res = await api.me.artworks[':id'].$get({ param: { id: artworkId } }).catch(() => null);
  return res?.ok ? ownArtworkSchema.parse(await res.json()) : null;
}

/**
 * A raw draft the artist did not accept: it goes. Best effort, and `keepalive` so it also
 * goes when the page is being left; one left behind is failed by the nightly cleanup.
 */
export function abandon(artworkId: string) {
  void api.artworks[':id']
    .$delete({ param: { id: artworkId } }, { init: { keepalive: true } })
    .catch(() => undefined);
}
