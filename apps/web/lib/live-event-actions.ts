'use client';

import { useCallback, useState } from 'react';

import { api } from '@/lib/api';

/**
 * An organiser's step on a running event (ROADMAP 11.2–11.4): the answer is the new state,
 * but the channel brings it to this screen and every other, so only failure matters here.
 */
export function useLiveEventAction() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = useCallback(async (request: () => Promise<Response>) => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await request();
      if (res.status !== 200) setFailed(true);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }, []);
  return { busy, failed, run };
}

/** The organiser's steps once the drawing runs: the rest moves by itself (11.8). */
export function voteActions(id: string) {
  const routes = api['live-events'][':id'];
  const param = { param: { id } };
  return {
    pause: () => routes['pause-voting'].$post(param),
    resume: () => routes['resume-voting'].$post(param),
    skip: (slideIndex: number) => routes['skip-slide'].$post({ ...param, json: { slideIndex } }),
    /** "Vote now": photos close, the vote begins at once (11.8). */
    voteNow: () => routes['close-submissions'].$post(param),
    share: () => routes['share-results'].$post(param),
    hide: (submissionId: string) =>
      routes.submissions[':submissionId'].hide.$post({ param: { id, submissionId } }),
  };
}
