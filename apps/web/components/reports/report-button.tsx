'use client';

import {
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
} from '@tuval/shared';
import { FlagIcon } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * "Şikâyet et" (ROADMAP 6.9): a quiet link beside the content that opens a short form, a
 * reason and an optional note. Signed out, it leads to sign-in and back. The platform's
 * admins see the report in /admin; the reporter hears the outcome as a notification.
 */
export function ReportButton({
  targetType,
  targetRef,
  signInHref,
  className,
}: {
  targetType: ReportTargetType;
  /** A work's id, a post's or club's slug, a person's username. */
  targetRef: string;
  /** Set when signed out. */
  signInHref: string | null;
  className?: string;
}) {
  const t = useTranslations('reports');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed' | 'missing'>('idle');

  const trigger = (
    <>
      <FlagIcon aria-hidden />
      {t('open')}
    </>
  );
  const triggerClass = cn(
    'inline-flex items-center gap-1.5 type-label-info text-muted-foreground hover:text-foreground',
    className,
  );

  if (signInHref) {
    return (
      <Link href={signInHref} className={triggerClass} data-slot="report">
        {trigger}
      </Link>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!reason) {
      setState('missing');
      return;
    }
    setState('sending');
    const res = await api.reports.$post({
      json: { targetType, ref: targetRef, reason, note },
    });
    setState(res.ok ? 'sent' : 'failed');
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next && state === 'sent') {
      setReason(null);
      setNote('');
      setState('idle');
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger className={triggerClass} data-slot="report">
        {trigger}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(`title.${targetType}`)}</DialogTitle>
          <DialogDescription>{t('hint')}</DialogDescription>
        </DialogHeader>
        {state === 'sent' ? (
          <div className="grid gap-4">
            <p role="status" className="type-body">
              {t('sent')}
            </p>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('close')}
            </Button>
          </div>
        ) : (
          <form noValidate className="grid gap-6" onSubmit={(event) => void onSubmit(event)}>
            <fieldset
              className="grid gap-2"
              aria-describedby={state === 'missing' ? `${id}-missing` : undefined}
            >
              <legend className="mb-1 type-label">{t('reason')}</legend>
              {REPORT_REASONS.map((value) => (
                <label
                  key={value}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-input px-3 has-checked:border-foreground has-focus-visible:focus-ring"
                >
                  <input
                    type="radio"
                    name={`${id}-reason`}
                    value={value}
                    checked={reason === value}
                    onChange={() => setReason(value)}
                    className="size-4 accent-foreground focus-visible:outline-none"
                  />
                  <span className="type-body">{t(`reasons.${value}`)}</span>
                </label>
              ))}
              {state === 'missing' ? (
                <p id={`${id}-missing`} role="alert" className="type-label-info text-destructive">
                  {t('pickReason')}
                </p>
              ) : null}
            </fieldset>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-note`}>{t('note')}</Label>
              <Textarea
                id={`${id}-note`}
                value={note}
                maxLength={REPORT_NOTE_MAX}
                rows={3}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
            {state === 'failed' ? (
              <p role="alert" className="type-label-info text-destructive">
                {t('failed')}
              </p>
            ) : null}
            <Button type="submit" disabled={state === 'sending'}>
              {state === 'sending' ? t('sending') : t('send')}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
