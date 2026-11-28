import {
  DigitizerError,
  digitizerResponseSchema,
  type DigitizeRequest,
  type DigitizerClient,
} from '../lib/digitizer';
import type { BucketKind } from '../lib/storage';
import type { MemoryStorage } from './storage';

/** A digitizer answer as apps/digitizer sends it (with `tip`, which the API drops). */
export const DIGITIZER_ANSWER = {
  corners: [
    [10, 20],
    [410, 22],
    [408, 320],
    [12, 318],
  ],
  cornerConfidence: 0.91,
  alternateCorners: [
    [2, 4],
    [418, 6],
    [416, 334],
    [4, 332],
  ],
  aspectSource: 'user',
  calibrationCard: 'used',
  width: 2100,
  height: 2940,
  bytes: 123_456,
  sha256: 'b'.repeat(64),
  params: { S1: {} },
  quality: {
    score: 78,
    verdict: 'good',
    issues: [{ code: 'GLARE', region: [0, 0, 0.2, 0.1], tip: 'tilt the phone' }],
  },
  timingsMs: { S1: 120 },
  pipelineVersion: '1.0.0',
};

export interface FakeDigitizer extends DigitizerClient {
  calls: DigitizeRequest[];
  /** What the next calls do: answer (default), or fail, retryable or not. */
  next: 'answer' | 'retryable' | 'permanent';
}

/**
 * Records requests and answers with DIGITIZER_ANSWER (corners echoed when given). Given
 * the memory storage, it also "uploads" `output` to the key in the presigned PUT, as the
 * real digitizer does.
 */
export function createFakeDigitizer(
  storage?: MemoryStorage,
  output: Uint8Array = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
): FakeDigitizer {
  const fake: FakeDigitizer = {
    calls: [],
    next: 'answer',
    digitize(request) {
      fake.calls.push(request);
      if (fake.next !== 'answer') {
        return Promise.reject(new DigitizerError('fake failure', fake.next === 'retryable', 502));
      }
      if (storage) {
        // https://storage.test/{bucket}/{key}?… (test/storage.ts)
        const [bucket, ...key] = new URL(request.output.putUrl).pathname.slice(1).split('/');
        storage.upload(bucket as BucketKind, key.join('/'), output, 'image/jpeg');
      }
      const answer = digitizerResponseSchema.parse({
        ...DIGITIZER_ANSWER,
        ...(request.hints.corners
          ? {
              corners: request.hints.corners,
              alternateCorners: null,
              cornerConfidence: 1,
              aspectSource: 'user',
            }
          : {}),
      });
      return Promise.resolve(answer);
    },
  };
  return fake;
}
