import type { DigitizeCorners, DigitizeRunState } from '@tuval/shared';

import type { DigitizerResponse } from '../../lib/digitizer';
import type { Artwork } from '../artworks/repository';

/**
 * `artworks.digitization.server`: the artist's server digitization runs (ROADMAP 9.4).
 * Only the latest run counts; a result for an earlier one is thrown away.
 */
export interface ServerDigitization {
  run: number;
  state: DigitizeRunState;
  /** What the run was asked for. */
  corners: DigitizeCorners | null;
  /** The camera's live detection (ROADMAP 9.6a), carried from run to run. */
  suggestedCorners?: DigitizeCorners | null;
  /** The raw frames that arrived as declared (ROADMAP 9.6b), checked on the first run. */
  frames?: number[];
  enhance: boolean;
  requestedAt: string;
  /** The digitizer's whole answer (params and timings too), once the run is done. */
  result: DigitizerResponse | null;
  /** Why the run failed, for logs and support; the app only sees `failed`. */
  error: string | null;
  /** Set when the artist accepted a run and the work went on to processing. */
  accepted?: { run: number; quarterTurns: number; at: string };
}

export function serverOf(artwork: Artwork): ServerDigitization | null {
  return (artwork.digitization as { server?: ServerDigitization } | null)?.server ?? null;
}

/** The draft's file as the app declared it (artworks/service.ts keeps it there). */
export interface DeclaredFrame {
  mime: string;
  bytes: number;
  width: number;
  height: number;
  sha256: string;
}

export function declaredFrameOf(artwork: Artwork): DeclaredFrame | null {
  return (artwork.digitization as { declared?: DeclaredFrame } | null)?.declared ?? null;
}

/** A burst's other frames as declared, frame 1 first (ROADMAP 9.6b). */
export function declaredExtraFramesOf(artwork: Artwork): DeclaredFrame[] {
  return (
    (artwork.digitization as { declaredFrames?: DeclaredFrame[] } | null)?.declaredFrames ?? []
  );
}
