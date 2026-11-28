// The server digitization calls (ROADMAP 9.4): raw draft, the photo's PUT, runs, accept.
// Every failure becomes a FallbackError, whose reason the review screen shows.
import type {
  ArtworkDraftTicket,
  DigitizationState,
  DigitizeCorners,
  OwnArtwork,
} from '@tuval/shared';
import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { File } from 'expo-file-system';

import { api, errorCodeOf } from '@/lib/api';

import type { DraftBody } from '../upload/queue-state';
import type { SourceImage } from '../upload/render';
import { fallbackOfStatus, type FallbackReason } from './state';

export class FallbackError extends Error {
  constructor(readonly reason: FallbackReason) {
    super(`server digitization stopped: ${reason}`);
    this.name = 'FallbackError';
  }
}

async function refused(res: Response | { status: number; json(): Promise<unknown> }) {
  return new FallbackError(fallbackOfStatus(res.status, await errorCodeOf(res)));
}

/** fetch throws on no connection: that is "offline", whatever the request was. */
async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof FallbackError) throw error;
    throw new FallbackError('offline');
  }
}

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function describe(image: SourceImage) {
  const file = new File(image.uri);
  const bytes = await file.bytes();
  return {
    file,
    declared: {
      mime: 'image/jpeg' as const,
      bytes: bytes.byteLength,
      width: image.width,
      height: image.height,
      sha256: hex(await digest(CryptoDigestAlgorithm.SHA256, bytes)),
    },
  };
}

/**
 * Opens a raw draft for the photo and uploads it. The photo is the upright JPEG the
 * phone made of the capture, so the server's corners are in its pixels. A burst's other
 * frames (ROADMAP 9.6b) go up after it; one that fails is left out, not an error: the
 * server digitizes the photo alone then.
 */
export function sendRawPhoto(
  source: SourceImage,
  draft: Omit<DraftBody, 'file'>,
  frames: readonly SourceImage[] = [],
): Promise<{ artworkId: string }> {
  return call(async () => {
    const { file, declared } = await describe(source);
    const extras = await Promise.all(frames.map(describe));
    const res = await api.artworks.drafts.$post({
      json: {
        ...draft,
        source: 'raw',
        file: declared,
        extraFrames: extras.map((extra) => extra.declared),
      },
    });
    const status: number = res.status;
    if (status !== 201) throw await refused(res);
    const ticket = (await res.json()) as ArtworkDraftTicket;
    const put = await file.upload(ticket.upload.url, {
      httpMethod: 'PUT',
      headers: ticket.upload.headers,
    });
    if (put.status < 200 || put.status >= 300) {
      await abandon(ticket.artwork.id);
      throw new FallbackError(put.status >= 500 ? 'offline' : 'failed');
    }
    await Promise.all(
      extras.map(async (extra, i) => {
        const target = ticket.frameUploads[i];
        if (!target) return;
        await extra.file
          .upload(target.url, { httpMethod: 'PUT', headers: target.headers })
          .catch(() => undefined);
      }),
    );
    return { artworkId: ticket.artwork.id };
  });
}

export function startRun(
  artworkId: string,
  input: {
    corners: DigitizeCorners | null;
    /** The camera's live corners at the shot (ROADMAP 9.6a); the server weighs them. */
    suggestedCorners?: DigitizeCorners | null;
    enhance: boolean;
  },
): Promise<DigitizationState> {
  return call(async () => {
    const res = await api.artworks[':id'].digitize.$post({
      param: { id: artworkId },
      json: input,
    });
    const status: number = res.status;
    if (status !== 202) throw await refused(res);
    return (await res.json()) as DigitizationState;
  });
}

export function getRun(artworkId: string): Promise<DigitizationState> {
  return call(async () => {
    const res = await api.me.artworks[':id'].digitization.$get({ param: { id: artworkId } });
    const status: number = res.status;
    if (status !== 200) throw await refused(res);
    return (await res.json()) as DigitizationState;
  });
}

export function acceptRun(
  artworkId: string,
  run: number,
  quarterTurns: number,
): Promise<OwnArtwork> {
  return call(async () => {
    const res = await api.artworks[':id'].digitization.accept.$post({
      param: { id: artworkId },
      json: { run, quarterTurns },
    });
    const status: number = res.status;
    if (status !== 200) throw await refused(res);
    return (await res.json()) as OwnArtwork;
  });
}

/**
 * The artist went on with the phone's own correction: the server draft is not needed.
 * Best effort; a draft left behind is failed by the nightly cleanup.
 */
export async function abandon(artworkId: string): Promise<void> {
  try {
    await api.artworks[':id'].$delete({ param: { id: artworkId } });
  } catch {
    // Offline: the cleanup will see to it.
  }
}
