'use client';

import { POST_PIN_DAYS, type ErrorBody, type ManagedPost } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { clubPostsManagePath } from '@/lib/club-paths';
import { istanbulInputToIso, isoToIstanbulInput } from '@/lib/istanbul-time';
import type { PostSaver } from '@/lib/post-saver';

/**
 * When the post reaches its readers (ARCHITECTURE.md §8.5): now, at a set time, or back
 * to a draft; pinning it for a week or a month; deleting it. Each waits for the editor's
 * pending save, so what goes out is what was written.
 */

type Failure = 'incomplete' | 'schedule' | 'conflict' | 'tooMany' | 'generic';

async function failureOf(res: Response): Promise<Failure> {
  const status: number = res.status;
  if (status === 429) return 'tooMany';
  if (status === 409) return 'conflict';
  try {
    const code = ((await res.json()) as ErrorBody).error.code;
    if (code === 'POST_INCOMPLETE') return 'incomplete';
    if (code === 'POST_SCHEDULE_INVALID') return 'schedule';
  } catch {
    // Not ours to read.
  }
  return 'generic';
}

/** An hour from now, on the quarter hour: a sensible first offer. */
function defaultScheduleValue(): string {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setUTCMinutes(Math.ceil(date.getUTCMinutes() / 15) * 15, 0, 0);
  return isoToIstanbulInput(date.toISOString());
}

interface PostPublishingProps {
  post: ManagedPost;
  clubSlug: string;
  saver: PostSaver;
}

export function PostPublishing({ post, clubSlug, saver }: PostPublishingProps) {
  const t = useTranslations('clubs.postEditor.publishing');
  const format = useFormatter();
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [publishAt, setPublishAt] = useState(defaultScheduleValue);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const date = (value: string) =>
    format.dateTime(new Date(value), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  /** Saves first, then runs the action in the queue and takes in the post it returns. */
  async function act(send: () => Promise<Response>) {
    setBusy(true);
    setFailure(null);
    if (!(await saver.flush())) {
      setBusy(false);
      setFailure('generic');
      return false;
    }
    const ok = await saver
      .exclusive(async () => {
        const res = await send();
        if (res.status !== 200) {
          setFailure(await failureOf(res));
          return false;
        }
        saver.adopt((await res.json()) as ManagedPost);
        return true;
      })
      .catch(() => {
        setFailure('generic');
        return false;
      });
    setBusy(false);
    return ok;
  }

  const param = { param: { id: post.id } };
  const routes = api.posts[':id'];

  async function schedule() {
    const iso = istanbulInputToIso(publishAt);
    if (!iso) return setFailure('schedule');
    if (await act(() => routes.schedule.$post({ ...param, json: { publishAt: iso } }))) {
      setScheduling(false);
    }
  }

  async function remove() {
    setBusy(true);
    setFailure(null);
    await saver.flush();
    const res = await saver.exclusive(() => routes.$delete(param)).catch(() => null);
    if (res?.status === 204) {
      router.push(clubPostsManagePath(clubSlug));
      router.refresh();
      return;
    }
    setBusy(false);
    setFailure(res ? await failureOf(res) : 'generic');
  }

  const out = post.status === 'published';
  const waiting = post.status === 'scheduled';

  return (
    <section
      aria-labelledby={`${id}-title`}
      data-slot="post-publishing"
      className="grid gap-6 border-t border-cetvel pt-8"
    >
      <div className="grid gap-2">
        <h2 id={`${id}-title`} className="type-h4">
          {t('title')}
        </h2>
        <p role="status" data-slot="post-status" data-status={post.status} className="type-body">
          {out && post.publishedAt
            ? t('state.published', { date: date(post.publishedAt) })
            : waiting && post.publishAt
              ? t('state.scheduled', { date: date(post.publishAt) })
              : t('state.draft')}
        </p>
        {out ? (
          <p className="type-label-info text-muted-foreground">
            {post.visibility === 'members' ? t('liveMembers') : t('livePublic')}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {!out ? (
          <Button
            type="button"
            disabled={busy}
            onClick={() => void act(() => routes.publish.$post(param))}
          >
            {t('publishNow')}
          </Button>
        ) : null}
        {!out && !scheduling ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setScheduling(true)}
          >
            {waiting ? t('reschedule') : t('schedule')}
          </Button>
        ) : null}
        {out || waiting ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void act(() => routes.unpublish.$post(param))}
          >
            {out ? t('unpublish') : t('cancelSchedule')}
          </Button>
        ) : null}
      </div>

      {scheduling ? (
        <form
          className="flex flex-wrap items-end gap-2"
          aria-label={t('scheduleForm')}
          onSubmit={(event) => {
            event.preventDefault();
            void schedule();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-at`}>{t('publishAt')}</Label>
            <Input
              id={`${id}-at`}
              type="datetime-local"
              value={publishAt}
              aria-describedby={`${id}-at-hint`}
              onChange={(event) => setPublishAt(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy}>
            {t('scheduleConfirm')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => setScheduling(false)}
          >
            {t('cancel')}
          </Button>
          <p id={`${id}-at-hint`} className="w-full type-label-info text-muted-foreground">
            {t('publishAtHint')}
          </p>
        </form>
      ) : null}

      <fieldset className="grid gap-2">
        <legend className="mb-1 type-label">{t('pin.title')}</legend>
        <p className="type-label-info text-muted-foreground">
          {post.pinnedUntil ? t('pin.until', { date: date(post.pinnedUntil) }) : t('pin.none')}
        </p>
        <div className="flex flex-wrap gap-2">
          {POST_PIN_DAYS.map((days) => (
            <Button
              key={days}
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void act(() => routes.pin.$post({ ...param, json: { days } }))}
            >
              {t('pin.days', { days })}
            </Button>
          ))}
          {post.pinnedUntil ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void act(() => routes.pin.$post({ ...param, json: { days: null } }))}
            >
              {t('pin.lift')}
            </Button>
          ) : null}
        </div>
      </fieldset>

      {failure ? <FormMessage tone="error">{t(`errors.${failure}`)}</FormMessage> : null}

      <div className="grid justify-items-start gap-2 border-t border-cetvel pt-6">
        {confirmDelete ? (
          <>
            <p className="type-label-info">{t('deleteConfirm')}</p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => void remove()}
              >
                {t('delete')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                {t('cancel')}
              </Button>
            </div>
          </>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            {t('delete')}
          </Button>
        )}
      </div>
    </section>
  );
}
