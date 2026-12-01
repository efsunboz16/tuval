import { DigitizerError, type DigitizeSurface } from '../lib/digitizer';
import { digitizedKey, rawFrameKey } from '../lib/storage-keys';
import { findArtworkById, type Artwork } from '../modules/artworks/repository';
import { isRawDraft } from '../modules/artworks/service';
import { updateServerDigitization } from '../modules/digitize/repository';
import { serverOf, type ServerDigitization } from '../modules/digitize/state';
import { settleEventWork } from '../modules/live-events/submissions';
import type { JobHandler } from './context';

/** The digitizer fetches and uploads at once; ten minutes covers a retry too. */
const DIGITIZER_URL_TTL_SECONDS = 10 * 60;
const MAX_LONG_EDGE = 4096;

/** The pipeline's surface hint from the artwork's own (paper also stands for card and wood). */
export function surfaceHint(surface: Artwork['surface']): DigitizeSurface {
  return surface === 'tuval' ? 'canvas' : 'paper';
}

/** Both dimensions, or none: the pipeline needs the ratio. */
export function sizeHint(artwork: Pick<Artwork, 'heightCm' | 'widthCm'>) {
  return artwork.heightCm && artwork.widthCm ? { h: artwork.heightCm, w: artwork.widthCm } : null;
}

/**
 * `digitize.run` (ROADMAP 9.4): sends the raw photo of a draft to the digitizer for run
 * `run` and writes the answer back. A run the artist has replaced since (new corners, the
 * enhancement switch) is skipped, and if it finished meanwhile its result is discarded.
 * A refusal that a retry cannot change fails the run at once; the last attempt's failure
 * does too. The app then offers to finish on the phone.
 */
export const runDigitization: JobHandler<'digitize.run'> = async (
  deps,
  { artworkId, run },
  attempt,
) => {
  const { db, storage, logger, digitizer } = deps;
  const artwork = await findArtworkById(db, artworkId);
  const server = artwork ? serverOf(artwork) : null;
  if (
    !artwork ||
    !isRawDraft(artwork) ||
    artwork.status !== 'uploading' ||
    server?.run !== run ||
    server.state !== 'pending'
  ) {
    logger.info({ artworkId, run }, 'digitize.run: superseded or gone');
    return;
  }

  const finish = (outcome: Pick<ServerDigitization, 'state' | 'result' | 'error'>) =>
    updateServerDigitization(db, artworkId, (current, before) =>
      current.status === 'uploading' && before?.run === run && before.state === 'pending'
        ? { ...before, ...outcome }
        : null,
    );

  if (!digitizer) {
    await finish({ state: 'failed', result: null, error: 'digitizer not configured' });
    logger.warn({ artworkId }, 'digitize.run: no digitizer configured in the worker');
    await settleEventWork(deps, artworkId);
    return;
  }

  const output = digitizedKey(artworkId, run);
  try {
    // The photo and the burst's frames that arrived (ROADMAP 9.6b), the photo first.
    const frameUrls = Promise.all(
      (server.frames ?? [0]).map((n) =>
        storage.presignGet({
          bucket: 'private',
          key: rawFrameKey(artworkId, n),
          expiresInSeconds: DIGITIZER_URL_TTL_SECONDS,
        }),
      ),
    );
    const [frames, putUrl] = await Promise.all([
      frameUrls,
      storage.presignPut({
        bucket: 'private',
        key: output,
        contentType: 'image/jpeg',
        expiresInSeconds: DIGITIZER_URL_TTL_SECONDS,
      }),
    ]);
    const result = await digitizer.digitize({
      artworkId,
      frames,
      hints: {
        corners: server.corners,
        suggestedCorners: server.suggestedCorners ?? null,
        physicalSize: sizeHint(artwork),
        surface: surfaceHint(artwork.surface),
        calibrationCard: false,
        enhance: server.enhance,
      },
      output: { putUrl, maxLongEdge: MAX_LONG_EDGE },
    });

    const written = await finish({ state: 'done', result, error: null });
    if (!written) {
      // Replaced or deleted while the digitizer worked: its file is not wanted.
      await storage.delete('private', output);
      logger.info({ artworkId, run }, 'digitize.run: result discarded');
      return;
    }
    logger.info(
      { artworkId, run, score: result.quality.score, timingsMs: result.timingsMs },
      'digitize.run: done',
    );
    // A live event's work goes on without the artist's review (ROADMAP 11.3).
    await settleEventWork(deps, artworkId);
  } catch (error) {
    const retryable = !(error instanceof DigitizerError) || error.retryable;
    if (retryable && !attempt.last) throw error;
    const reason = error instanceof DigitizerError ? error.message : String(error);
    await finish({ state: 'failed', result: null, error: reason });
    logger.warn({ artworkId, run, err: error }, 'digitize.run: failed');
    await settleEventWork(deps, artworkId);
  }
};
