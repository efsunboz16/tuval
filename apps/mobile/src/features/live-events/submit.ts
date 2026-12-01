// Sending a live event's work from the phone (ROADMAP 11.3, EVENTS.md §3.4): the photo as
// taken for the server's digitization, and the phone's own correction (v0) shown until
// that is done. The server counts the moment the photo reached storage.
import type {
  DigitizeCorners,
  LiveEventSubmission,
  LiveEventSubmissionTicket,
} from '@tuval/shared';
import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { File } from 'expo-file-system';

import { api, errorCodeOf } from '@/lib/api';

import { defaultQuad } from '../upload/homography';
import { renderArtwork, type RenderedImage, type SourceImage } from '../upload/render';
import { quadOfCorners, SendFailure, sendErrorOf } from './submit-state';

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function describe(image: SourceImage) {
  const bytes = await new File(image.uri).bytes();
  return {
    mime: 'image/jpeg' as const,
    bytes: bytes.byteLength,
    width: image.width,
    height: image.height,
    sha256: hex(await digest(CryptoDigestAlgorithm.SHA256, bytes)),
  };
}

/** The phone's correction from the camera's corners, or the whole photo without them. */
export async function correctOnPhone(
  source: SourceImage,
  suggested: DigitizeCorners | null,
): Promise<RenderedImage> {
  const whole = defaultQuad(source.width, source.height);
  const rendered =
    (suggested ? await renderArtwork(source, quadOfCorners(suggested), 0) : null) ??
    (await renderArtwork(source, whole, 0));
  if (!rendered) throw new SendFailure('failed');
  return rendered;
}

async function refused(res: { status: number; json(): Promise<unknown> }) {
  return new SendFailure(sendErrorOf(res.status, await errorCodeOf(res)));
}

/** Both files up, then complete; any network trouble is "offline", worth a retry. */
export async function sendEventWork(
  eventId: string,
  source: SourceImage,
  preview: RenderedImage,
  suggested: DigitizeCorners | null,
): Promise<LiveEventSubmission> {
  try {
    const res = await api['live-events'][':id'].submissions.$post({
      param: { id: eventId },
      json: {
        file: await describe(source),
        preview: {
          mime: preview.mime,
          bytes: preview.bytes,
          width: preview.width,
          height: preview.height,
          sha256: preview.sha256,
        },
        suggestedCorners: suggested,
      },
    });
    const status: number = res.status;
    if (status !== 201) throw await refused(res);
    const ticket = (await res.json()) as LiveEventSubmissionTicket;
    const puts = await Promise.all([
      new File(source.uri).upload(ticket.upload.url, {
        httpMethod: 'PUT',
        headers: ticket.upload.headers,
      }),
      new File(preview.uri).upload(ticket.previewUpload.url, {
        httpMethod: 'PUT',
        headers: ticket.previewUpload.headers,
      }),
    ]);
    if (puts.some((put) => put.status < 200 || put.status >= 300)) {
      throw new SendFailure('offline');
    }
    const done = await api['live-events'][':id'].submissions.complete.$post({
      param: { id: eventId },
      json: { artworkId: ticket.artworkId },
    });
    const doneStatus: number = done.status;
    if (doneStatus !== 200) throw await refused(done);
    return (await done.json()) as LiveEventSubmission;
  } catch (error) {
    if (error instanceof SendFailure) throw error;
    throw new SendFailure('offline');
  }
}
