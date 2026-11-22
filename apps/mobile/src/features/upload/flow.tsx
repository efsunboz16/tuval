import { createContext, use, useMemo, useState, type ReactNode } from 'react';

import type { Quad } from './homography';
import type { RenderedImage, SourceImage } from './render';

/** The work in hand while the upload screens pass it along: photo → corners → result. */
interface UploadFlow {
  source: SourceImage | null;
  /** Corners in the photo's pixels, and quarter turns of the result. */
  quad: Quad | null;
  turns: number;
  rendered: RenderedImage | null;
  setSource: (source: SourceImage) => void;
  setEdit: (quad: Quad, turns: number) => void;
  setRendered: (rendered: RenderedImage) => void;
  reset: () => void;
}

const UploadFlowContext = createContext<UploadFlow | null>(null);

export function UploadFlowProvider({ children }: { children: ReactNode }) {
  const [source, setSourceState] = useState<SourceImage | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [turns, setTurns] = useState(0);
  const [rendered, setRenderedState] = useState<RenderedImage | null>(null);

  const value = useMemo<UploadFlow>(
    () => ({
      source,
      quad,
      turns,
      rendered,
      setSource: (next) => {
        // A new photo starts over: its corners are not the last photo's.
        setSourceState(next);
        setQuad(null);
        setTurns(0);
        setRenderedState(null);
      },
      setEdit: (nextQuad, nextTurns) => {
        setQuad(nextQuad);
        setTurns(nextTurns);
      },
      setRendered: setRenderedState,
      reset: () => {
        setSourceState(null);
        setQuad(null);
        setTurns(0);
        setRenderedState(null);
      },
    }),
    [source, quad, turns, rendered],
  );

  return <UploadFlowContext value={value}>{children}</UploadFlowContext>;
}

export function useUploadFlow(): UploadFlow {
  const flow = use(UploadFlowContext);
  if (!flow) throw new Error('useUploadFlow outside UploadFlowProvider');
  return flow;
}
