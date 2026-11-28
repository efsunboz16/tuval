import { createHmac } from 'node:crypto';

import { digitizeResultSchema, type DigitizeCorners } from '@tuval/shared';
import { z } from 'zod';

/**
 * The API's side of `POST /v1/digitize` (DIGITIZATION.md §5, apps/digitizer/app). The
 * body is signed with the secret both sides share; `issuedAt` lets the digitizer refuse
 * a replayed request. Frames and the result travel through presigned URLs only: no image
 * bytes pass through here.
 */

export const SIGNATURE_HEADER = 'X-Signature';

/** hex(HMAC-SHA256(body, secret)), as apps/digitizer/app/security.py checks it. */
export function signBody(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

export type DigitizeSurface = 'paper' | 'canvas' | 'glass';

export interface DigitizeRequest {
  artworkId: string;
  frames: string[];
  hints: {
    corners: DigitizeCorners | null;
    suggestedCorners: DigitizeCorners | null;
    physicalSize: { h: number; w: number } | null;
    surface: DigitizeSurface;
    calibrationCard: boolean;
    enhance: boolean;
  };
  output: { putUrl: string; maxLongEdge: number };
}

export const digitizerResponseSchema = digitizeResultSchema.extend({
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  params: z.record(z.string(), z.unknown()),
  timingsMs: z.record(z.string(), z.number()),
});
export type DigitizerResponse = z.infer<typeof digitizerResponseSchema>;

/** A refused or failed call. `retryable`: the same request may work later. */
export class DigitizerError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status: number | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'DigitizerError';
  }
}

export interface DigitizerClient {
  digitize(request: DigitizeRequest): Promise<DigitizerResponse>;
}

export interface DigitizerConfig {
  url: string;
  secret: string;
  /** A 4096 px pipeline run takes seconds; this is for a stuck service. */
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => Date;
}

/** Codes that will not change on a retry: the request or the frame itself is wrong. */
const PERMANENT_CODES = new Set(['VALIDATION_ERROR', 'DIGITIZE_FRAME_INVALID', 'UNAUTHORIZED']);

export function createDigitizerClient(config: DigitizerConfig): DigitizerClient {
  const endpoint = new URL('/v1/digitize', config.url).toString();
  const send = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? 90_000;

  return {
    async digitize(request) {
      const body = JSON.stringify({
        artworkId: request.artworkId,
        issuedAt: (config.now?.() ?? new Date()).toISOString(),
        frames: request.frames,
        hints: request.hints,
        output: request.output,
      });
      let response: Response;
      try {
        response = await send(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            [SIGNATURE_HEADER]: signBody(body, config.secret),
          },
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throw new DigitizerError(`digitizer unreachable: ${String(error)}`, true);
      }

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const code =
          z.object({ error: z.object({ code: z.string() }) }).safeParse(payload).data?.error.code ??
          null;
        const retryable =
          response.status === 429 || (response.status >= 500 && !PERMANENT_CODES.has(code ?? ''));
        throw new DigitizerError(
          `digitizer answered ${response.status} ${code ?? ''}`.trim(),
          retryable,
          response.status,
          code,
        );
      }
      const parsed = digitizerResponseSchema.safeParse(payload);
      if (!parsed.success) {
        throw new DigitizerError('digitizer answer does not match the contract', false, 200);
      }
      return parsed.data;
    },
  };
}
