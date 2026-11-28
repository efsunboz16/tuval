import type { DigitizeCorners, DigitizeIssueCode } from '@tuval/shared';
import { createContext, use, useMemo, useState, type ReactNode } from 'react';

import type { Quad } from './homography';
import type { DraftBody } from './queue-state';
import type { RenderedImage, SourceImage } from './render';

/** The wall label, checked, with the web connection if there is one; the file comes later. */
export type FlowDraft = Omit<DraftBody, 'file'>;

export type SourceOrigin = 'camera' | 'gallery';

/** The review said "consider retaking": why, so the next shot can show it (ROADMAP 9.5). */
export interface Retake {
  issues: DigitizeIssueCode[];
  origin: SourceOrigin;
}

/**
 * The work in hand while the upload screens pass it along: photo → label → the server's
 * review (or, without the server, corners on the phone) → result.
 */
interface UploadFlow {
  source: SourceImage | null;
  origin: SourceOrigin | null;
  /** The camera's live corners at the shot, in the source's pixels (ROADMAP 9.6a). */
  suggested: DigitizeCorners | null;
  /** A burst's other frames, taken for glare (ROADMAP 9.6b); the server fills from them. */
  frames: SourceImage[];
  retake: Retake | null;
  draft: FlowDraft | null;
  /** Corners in the photo's pixels, and quarter turns of the result. */
  quad: Quad | null;
  turns: number;
  rendered: RenderedImage | null;
  /** A new photo; it also ends a retake. */
  setSource: (
    source: SourceImage,
    origin: SourceOrigin,
    suggested?: DigitizeCorners | null,
    frames?: SourceImage[],
  ) => void;
  /** Back to the source for another photo, keeping why the last one fell short. */
  askRetake: (issues: DigitizeIssueCode[]) => void;
  setDraft: (draft: FlowDraft) => void;
  setEdit: (quad: Quad, turns: number) => void;
  setRendered: (rendered: RenderedImage) => void;
  reset: () => void;
}

const UploadFlowContext = createContext<UploadFlow | null>(null);

export function UploadFlowProvider({ children }: { children: ReactNode }) {
  const [source, setSourceState] = useState<SourceImage | null>(null);
  const [origin, setOrigin] = useState<SourceOrigin | null>(null);
  const [suggested, setSuggested] = useState<DigitizeCorners | null>(null);
  const [frames, setFrames] = useState<SourceImage[]>([]);
  const [retake, setRetake] = useState<Retake | null>(null);
  const [draft, setDraft] = useState<FlowDraft | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [turns, setTurns] = useState(0);
  const [rendered, setRenderedState] = useState<RenderedImage | null>(null);

  const value = useMemo<UploadFlow>(
    () => ({
      source,
      origin,
      suggested,
      frames,
      retake,
      draft,
      quad,
      turns,
      rendered,
      setSource: (next, nextOrigin, nextSuggested = null, nextFrames = []) => {
        // A new photo starts over: its corners are not the last photo's.
        setSourceState(next);
        setOrigin(nextOrigin);
        setSuggested(nextSuggested);
        setFrames(nextFrames);
        setRetake(null);
        setDraft(null);
        setQuad(null);
        setTurns(0);
        setRenderedState(null);
      },
      askRetake: (issues) => setRetake({ issues, origin: origin ?? 'gallery' }),
      setDraft,
      setEdit: (nextQuad, nextTurns) => {
        setQuad(nextQuad);
        setTurns(nextTurns);
      },
      setRendered: setRenderedState,
      reset: () => {
        setSourceState(null);
        setOrigin(null);
        setSuggested(null);
        setFrames([]);
        setRetake(null);
        setDraft(null);
        setQuad(null);
        setTurns(0);
        setRenderedState(null);
      },
    }),
    [source, origin, suggested, frames, retake, draft, quad, turns, rendered],
  );

  return <UploadFlowContext value={value}>{children}</UploadFlowContext>;
}

export function useUploadFlow(): UploadFlow {
  const flow = use(UploadFlowContext);
  if (!flow) throw new Error('useUploadFlow outside UploadFlowProvider');
  return flow;
}
