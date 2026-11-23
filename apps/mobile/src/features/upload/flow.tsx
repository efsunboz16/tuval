import { createContext, use, useMemo, useState, type ReactNode } from 'react';

import type { Quad } from './homography';
import type { DraftBody } from './queue-state';
import type { RenderedImage, SourceImage } from './render';

/** The wall label, checked, with the web connection if there is one; the file comes later. */
export type FlowDraft = Omit<DraftBody, 'file'>;

/**
 * The work in hand while the upload screens pass it along: photo → label → the server's
 * review (or, without the server, corners on the phone) → result.
 */
interface UploadFlow {
  source: SourceImage | null;
  draft: FlowDraft | null;
  /** Corners in the photo's pixels, and quarter turns of the result. */
  quad: Quad | null;
  turns: number;
  rendered: RenderedImage | null;
  setSource: (source: SourceImage) => void;
  setDraft: (draft: FlowDraft) => void;
  setEdit: (quad: Quad, turns: number) => void;
  setRendered: (rendered: RenderedImage) => void;
  reset: () => void;
}

const UploadFlowContext = createContext<UploadFlow | null>(null);

export function UploadFlowProvider({ children }: { children: ReactNode }) {
  const [source, setSourceState] = useState<SourceImage | null>(null);
  const [draft, setDraft] = useState<FlowDraft | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [turns, setTurns] = useState(0);
  const [rendered, setRenderedState] = useState<RenderedImage | null>(null);

  const value = useMemo<UploadFlow>(
    () => ({
      source,
      draft,
      quad,
      turns,
      rendered,
      setSource: (next) => {
        // A new photo starts over: its corners are not the last photo's.
        setSourceState(next);
        setDraft(null);
        setQuad(null);
        setTurns(0);
        setRenderedState(null);
      },
      setDraft,
      setEdit: (nextQuad, nextTurns) => {
        setQuad(nextQuad);
        setTurns(nextTurns);
      },
      setRendered: setRenderedState,
      reset: () => {
        setSourceState(null);
        setDraft(null);
        setQuad(null);
        setTurns(0);
        setRenderedState(null);
      },
    }),
    [source, draft, quad, turns, rendered],
  );

  return <UploadFlowContext value={value}>{children}</UploadFlowContext>;
}

export function useUploadFlow(): UploadFlow {
  const flow = use(UploadFlowContext);
  if (!flow) throw new Error('useUploadFlow outside UploadFlowProvider');
  return flow;
}
