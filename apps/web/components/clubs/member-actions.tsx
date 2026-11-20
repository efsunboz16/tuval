'use client';

import type { AssignableClubRole, ClubRole } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { fieldClassName } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * The club management's member controls (ROADMAP 6.4). Each press is one API call; the
 * page is then rendered again by the server. Only what the viewer's role allows is
 * offered, and the API checks again.
 */

function Failure({ show }: { show: boolean }) {
  const t = useTranslations('clubs.manageMembers');
  return show ? (
    <p role="alert" className="type-label-info text-destructive">
      {t('failed')}
    </p>
  ) : null;
}

/** Approve or reject a waiting request. */
export function RequestActions({
  slug,
  requestId,
  name,
}: {
  slug: string;
  requestId: string;
  name: string;
}) {
  const t = useTranslations('clubs.manageMembers');
  const router = useRouter();
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [failed, setFailed] = useState(false);

  async function review(decision: 'approve' | 'reject') {
    setBusy(decision);
    setFailed(false);
    const res = await api.clubs[':slug']['join-requests'][':id'].$patch({
      param: { slug, id: requestId },
      json: { decision },
    });
    setBusy(null);
    const status: number = res.status;
    // Answered by someone else meanwhile: the list will say so.
    if (res.ok || status === 409 || status === 404) return router.refresh();
    setFailed(true);
  }

  return (
    <div className="grid gap-1.5">
      <div role="group" aria-label={name} className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={() => void review('approve')}
        >
          {busy === 'approve' ? t('approving') : t('approve')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy !== null}
          onClick={() => void review('reject')}
        >
          {busy === 'reject' ? t('rejecting') : t('reject')}
        </Button>
      </div>
      <Failure show={failed} />
    </div>
  );
}

/** A member's role, and removing or banning them, each confirmed once. */
export function MemberActions({
  slug,
  userId,
  name,
  role,
  roles,
}: {
  slug: string;
  userId: string;
  name: string;
  role: ClubRole;
  roles: AssignableClubRole[];
}) {
  const t = useTranslations('clubs');
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState<'remove' | 'ban' | null>(null);

  function after(res: Response) {
    setBusy(false);
    const status: number = res.status;
    if (res.ok || status === 409 || status === 404) {
      setConfirm(null);
      router.refresh();
      return;
    }
    setFailed(true);
  }

  async function changeRole(next: string) {
    const chosen = roles.find((item) => item === next);
    if (!chosen || chosen === role) return;
    setBusy(true);
    setFailed(false);
    after(
      await api.clubs[':slug'].members[':userId'].$patch({
        param: { slug, userId },
        json: { role: chosen },
      }),
    );
  }

  async function remove(ban: boolean) {
    setBusy(true);
    setFailed(false);
    after(
      await api.clubs[':slug'].members[':userId'].$delete({
        param: { slug, userId },
        query: { ban: ban ? 'true' : 'false' },
      }),
    );
  }

  return (
    <div role="group" aria-label={name} className="grid gap-2 sm:justify-items-end">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-role`} className="sr-only">
          {t('manageMembers.role', { name })}
        </label>
        <select
          id={`${id}-role`}
          value={role}
          disabled={busy}
          onChange={(event) => void changeRole(event.target.value)}
          className={cn(fieldClassName, 'h-8 w-auto py-0 text-sm')}
        >
          {roles.map((item) => (
            <option key={item} value={item}>
              {t(`role.${item}`)}
            </option>
          ))}
        </select>
        {confirm === null ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setConfirm('remove')}
            >
              {t('manageMembers.remove')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setConfirm('ban')}
            >
              {t('manageMembers.ban')}
            </Button>
          </>
        ) : null}
      </div>
      {confirm !== null ? (
        <div className="grid gap-2 sm:justify-items-end">
          <p className="max-w-sm type-label-info sm:text-right">
            {t(confirm === 'ban' ? 'manageMembers.banConfirm' : 'manageMembers.removeConfirm', {
              name,
            })}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => void remove(confirm === 'ban')}
            >
              {t(confirm === 'ban' ? 'manageMembers.ban' : 'manageMembers.remove')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              {t('manageMembers.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
      <Failure show={failed} />
    </div>
  );
}

/** Lifts a ban: the person is an outsider again, free to ask or be invited. */
export function UnbanButton({
  slug,
  userId,
  name,
}: {
  slug: string;
  userId: string;
  name: string;
}) {
  const t = useTranslations('clubs.manageMembers');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function unban() {
    setBusy(true);
    setFailed(false);
    const res = await api.clubs[':slug'].members[':userId'].$delete({
      param: { slug, userId },
      query: { ban: 'false' },
    });
    setBusy(false);
    const status: number = res.status;
    if (res.ok || status === 404) return router.refresh();
    setFailed(true);
  }

  return (
    <div className="grid gap-1.5 sm:justify-items-end">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t('unbanName', { name })}
        disabled={busy}
        onClick={() => void unban()}
      >
        {busy ? t('unbanning') : t('unban')}
      </Button>
      <Failure show={failed} />
    </div>
  );
}
