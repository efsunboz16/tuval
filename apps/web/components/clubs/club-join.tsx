'use client';

import { JOIN_REQUEST_MESSAGE_MAX, type ClubDetail, type ErrorBody } from '@tuval/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { CLUBS_PATH, clubPath } from '@/lib/club-paths';
import { signInPathFor } from '@/lib/paths';

/**
 * How the viewer gets in or out of a club (ROADMAP 6.4), by the club's policy: an open
 * club is joined with one press, a request club is asked (with an optional note), an
 * invite-only club is entered through a link only. Members may leave; the owner hands
 * the club over first. The API decides; this only offers what makes sense.
 */

type JoinError = 'banned' | 'pending' | 'tooMany' | 'generic';

async function errorCodeOf(res: Response): Promise<string | null> {
  try {
    return ((await res.json()) as ErrorBody).error.code;
  } catch {
    return null;
  }
}

export function ClubJoin({ club, signedIn }: { club: ClubDetail; signedIn: boolean }) {
  const t = useTranslations('clubs.join');
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<JoinError | null>(null);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);

  const { role, joinRequest } = club.viewer;
  if (club.status === 'suspended' || role === 'owner') return null;

  async function done(res: Response) {
    setBusy(false);
    if (res.ok) {
      setAsking(false);
      setConfirmLeave(false);
      router.refresh();
      return;
    }
    const status: number = res.status;
    const code = await errorCodeOf(res);
    // The page is out of date (joined elsewhere, answered meanwhile): show it as it is.
    if (code === 'CLUB_ALREADY_MEMBER' || status === 404) return router.refresh();
    setError(
      code === 'CLUB_MEMBER_BANNED'
        ? 'banned'
        : code === 'CLUB_JOIN_REQUEST_PENDING'
          ? 'pending'
          : status === 429
            ? 'tooMany'
            : 'generic',
    );
  }

  async function join() {
    setBusy(true);
    setError(null);
    const trimmed = message.trim();
    await done(
      await api.clubs[':slug']['join-requests'].$post({
        param: { slug: club.slug },
        json: { message: trimmed === '' ? null : trimmed },
      }),
    );
  }

  async function withdraw() {
    setBusy(true);
    setError(null);
    await done(
      await api.clubs[':slug']['join-requests'].mine.$delete({ param: { slug: club.slug } }),
    );
  }

  async function leave() {
    setBusy(true);
    setError(null);
    const res = await api.clubs[':slug'].leave.$post({ param: { slug: club.slug } });
    // A private club is not to be seen once out of it.
    if (res.ok && club.visibility === 'private') {
      router.push(CLUBS_PATH);
      return;
    }
    await done(res);
  }

  const failure = error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null;

  if (role !== null) {
    return (
      <div data-slot="club-join" className="grid justify-items-start gap-2 md:justify-items-end">
        {confirmLeave ? (
          <div role="group" aria-label={t('leave')} className="grid gap-2 md:justify-items-end">
            <p className="max-w-xs type-label-info md:text-right">{t('leaveConfirm')}</p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => void leave()}
              >
                {busy ? t('leaving') : t('leave')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmLeave(false)}
              >
                {t('cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmLeave(true)}>
            {t('leave')}
          </Button>
        )}
        {failure}
      </div>
    );
  }

  if (club.joinPolicy === 'invite_only') return null;

  if (!signedIn) {
    return (
      <div data-slot="club-join">
        <Button asChild>
          <Link href={signInPathFor(clubPath(club.slug))}>{t('signIn')}</Link>
        </Button>
      </div>
    );
  }

  if (joinRequest === 'pending') {
    return (
      <div data-slot="club-join" className="grid justify-items-start gap-2 md:justify-items-end">
        <p role="status" className="type-label">
          {t('pending')}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void withdraw()}
        >
          {busy ? t('withdrawing') : t('withdraw')}
        </Button>
        {failure}
      </div>
    );
  }

  if (club.joinPolicy === 'open') {
    return (
      <div data-slot="club-join" className="grid justify-items-start gap-2 md:justify-items-end">
        <Button type="button" disabled={busy} onClick={() => void join()}>
          {busy ? t('joining') : t('join')}
        </Button>
        {failure}
      </div>
    );
  }

  // A club that takes requests.
  return (
    <div data-slot="club-join" className="grid w-full gap-3 md:w-80">
      {asking ? (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void join();
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor={`${id}-message`}>{t('message')}</Label>
            <Textarea
              id={`${id}-message`}
              value={message}
              maxLength={JOIN_REQUEST_MESSAGE_MAX}
              rows={3}
              aria-describedby={`${id}-message-hint`}
              onChange={(event) => setMessage(event.target.value)}
            />
            <p id={`${id}-message-hint`} className="type-label-info text-muted-foreground">
              {t('messageHint', { max: JOIN_REQUEST_MESSAGE_MAX })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? t('sending') : t('send')}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="md:justify-self-end">
          <Button type="button" onClick={() => setAsking(true)}>
            {t('ask')}
          </Button>
        </div>
      )}
      {failure}
    </div>
  );
}
