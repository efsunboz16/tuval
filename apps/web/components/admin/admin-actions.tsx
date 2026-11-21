'use client';

import { REPORT_RESOLUTION_MAX, type AdminClubAction } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';

/**
 * The platform panel's buttons (ROADMAP 6.9). Each press is one API call, then the server
 * renders the page again. Steps that take something away ask once more first. A 404 or
 * 409 means someone else got there first: the refreshed page shows how things stand.
 */

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function run(key: string, call: () => Promise<Response>) {
    setBusy(key);
    setFailed(false);
    const res = await call();
    setBusy(null);
    const status: number = res.status;
    if (res.ok || status === 404 || status === 409) {
      router.refresh();
      return true;
    }
    setFailed(true);
    return false;
  }
  return { busy, failed, run };
}

function Failure({ show }: { show: boolean }) {
  const t = useTranslations('admin');
  return show ? (
    <p role="alert" className="type-label-info text-destructive">
      {t('failed')}
    </p>
  ) : null;
}

/** A button that asks "emin misin?" in place before it acts. */
function ConfirmButton({
  label,
  confirmLabel,
  busy,
  disabled,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  busy: boolean;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations('admin');
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        {label}
      </Button>
    );
  }
  return (
    <span role="group" aria-label={label} className="inline-flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant="destructive"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {busy ? t('working') : confirmLabel}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
        {t('cancel')}
      </Button>
    </span>
  );
}

/** A report's answer, and the moderation steps its target allows. */
export function ReportActions({
  reportId,
  target,
}: {
  reportId: string;
  target: {
    type: 'artwork' | 'post' | 'user' | 'club';
    id: string;
    removed: boolean;
    /** Whom "Sahibini askıya al" would suspend; null when that is not offered. */
    suspendUserId: string | null;
    /** The club's id when it may be suspended. */
    suspendClubId: string | null;
  };
}) {
  const t = useTranslations('admin.reports');
  const id = useId();
  const { busy, failed, run } = useAction();
  const [resolution, setResolution] = useState('');

  const answer = (decision: 'resolved' | 'rejected') =>
    run(decision, () =>
      api.admin.reports[':id'].$patch({
        param: { id: reportId },
        json: { decision, resolution },
      }),
    );

  return (
    <div className="grid gap-4">
      <div role="group" aria-label={t('steps')} className="flex flex-wrap gap-2">
        {(target.type === 'artwork' || target.type === 'post') && !target.removed ? (
          <ConfirmButton
            label={t('remove')}
            confirmLabel={t('removeConfirm')}
            busy={busy === 'remove'}
            disabled={busy !== null}
            onConfirm={() =>
              void run('remove', () =>
                target.type === 'artwork'
                  ? api.admin.artworks[':id'].$delete({ param: { id: target.id } })
                  : api.admin.posts[':id'].$delete({ param: { id: target.id } }),
              )
            }
          />
        ) : null}
        {target.suspendUserId ? (
          <ConfirmButton
            label={target.type === 'user' ? t('suspendUser') : t('suspendOwner')}
            confirmLabel={t('suspendConfirm')}
            busy={busy === 'suspend-user'}
            disabled={busy !== null}
            onConfirm={() =>
              void run('suspend-user', () =>
                api.admin.users[':id'][':action'].$post({
                  param: { id: target.suspendUserId ?? '', action: 'suspend' },
                }),
              )
            }
          />
        ) : null}
        {target.suspendClubId ? (
          <ConfirmButton
            label={t('suspendClub')}
            confirmLabel={t('suspendConfirm')}
            busy={busy === 'suspend-club'}
            disabled={busy !== null}
            onConfirm={() =>
              void run('suspend-club', () =>
                api.admin.clubs[':id'][':action'].$post({
                  param: { id: target.suspendClubId ?? '', action: 'suspend' },
                }),
              )
            }
          />
        ) : null}
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-resolution`}>{t('resolution')}</Label>
        <Textarea
          id={`${id}-resolution`}
          rows={2}
          maxLength={REPORT_RESOLUTION_MAX}
          value={resolution}
          onChange={(event) => setResolution(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={() => void answer('resolved')}
        >
          {busy === 'resolved' ? t('working') : t('resolve')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => void answer('rejected')}
        >
          {busy === 'rejected' ? t('working') : t('reject')}
        </Button>
      </div>
      <Failure show={failed} />
    </div>
  );
}

/** Approve, verify, suspend: what the club's state allows. */
export function ClubActions({
  clubId,
  name,
  status,
  verified,
}: {
  clubId: string;
  name: string;
  status: 'pending' | 'active' | 'suspended';
  verified: boolean;
}) {
  const t = useTranslations('admin.clubs');
  const { busy, failed, run } = useAction();
  const act = (action: AdminClubAction) =>
    void run(action, () =>
      api.admin.clubs[':id'][':action'].$post({ param: { id: clubId, action } }),
    );

  return (
    <div className="grid gap-1.5">
      <div role="group" aria-label={name} className="flex flex-wrap gap-2">
        {status === 'pending' ? (
          <Button type="button" size="sm" disabled={busy !== null} onClick={() => act('approve')}>
            {busy === 'approve' ? t('working') : t('approve')}
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => act(verified ? 'unverify' : 'verify')}
        >
          {verified ? t('unverify') : t('verify')}
        </Button>
        {status === 'active' ? (
          <ConfirmButton
            label={t('suspend')}
            confirmLabel={t('suspendConfirm')}
            busy={busy === 'suspend'}
            disabled={busy !== null}
            onConfirm={() => act('suspend')}
          />
        ) : null}
        {status === 'suspended' ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => act('unsuspend')}
          >
            {t('unsuspend')}
          </Button>
        ) : null}
      </div>
      <Failure show={failed} />
    </div>
  );
}

/** Suspend an account or lift the suspension. */
export function UserActions({
  userId,
  name,
  status,
}: {
  userId: string;
  name: string;
  status: 'active' | 'suspended' | 'pending_deletion';
}) {
  const t = useTranslations('admin.users');
  const { busy, failed, run } = useAction();
  const act = (action: 'suspend' | 'unsuspend') =>
    void run(action, () =>
      api.admin.users[':id'][':action'].$post({ param: { id: userId, action } }),
    );

  if (status === 'pending_deletion') return null;
  return (
    <div className="grid gap-1.5">
      <div role="group" aria-label={name} className="flex flex-wrap gap-2">
        {status === 'active' ? (
          <ConfirmButton
            label={t('suspend')}
            confirmLabel={t('suspendConfirm')}
            busy={busy === 'suspend'}
            disabled={busy !== null}
            onConfirm={() => act('suspend')}
          />
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => act('unsuspend')}
          >
            {busy === 'unsuspend' ? t('working') : t('unsuspend')}
          </Button>
        )}
      </div>
      <Failure show={failed} />
    </div>
  );
}
