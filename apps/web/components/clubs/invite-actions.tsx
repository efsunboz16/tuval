'use client';

import { CheckIcon, CopyIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { fieldClassName } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/** The link in a read-only field, with a button that copies it. */
export function InviteLink({ url }: { url: string }) {
  const t = useTranslations('clubs.invites');
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy('copied');
    } catch {
      // No clipboard (an insecure origin, a refused permission): select it for the person.
      field.current?.select();
      setCopy('failed');
    }
  }

  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="sr-only">
        {t('list.link')}
      </label>
      <div className="flex gap-2">
        <input
          ref={field}
          id={id}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className={cn(fieldClassName, 'h-10 min-w-0 flex-1 font-mono text-sm')}
        />
        <Button type="button" variant="outline" onClick={() => void onCopy()}>
          {copy === 'copied' ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {t('copy')}
        </Button>
      </div>
      <p role="status" className="type-label-info text-muted-foreground">
        {copy === 'copied' ? t('copied') : copy === 'failed' ? t('copyFailed') : null}
      </p>
    </div>
  );
}

/** Revokes a link after asking once, in place. */
export function RevokeInvite({ slug, inviteId }: { slug: string; inviteId: string }) {
  const t = useTranslations('clubs.invites');
  const router = useRouter();
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy' | 'failed'>('idle');

  async function onRevoke() {
    setStep('busy');
    const res = await api.clubs[':slug'].invites[':id'].$delete({
      param: { slug, id: inviteId },
    });
    if (!res.ok) return setStep('failed');
    router.refresh();
  }

  if (step === 'idle' || step === 'failed') {
    return (
      <div className="grid gap-1.5">
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => setStep('confirm')}>
            {t('revoke')}
          </Button>
        </div>
        {step === 'failed' ? (
          <p role="alert" className="type-label-info text-destructive">
            {t('revokeFailed')}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div role="group" aria-label={t('revoke')} className="grid gap-2">
      <p className="type-label-info">{t('revokeConfirm')}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={step === 'busy'}
          onClick={() => void onRevoke()}
        >
          {step === 'busy' ? t('revoking') : t('revoke')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={step === 'busy'}
          onClick={() => setStep('idle')}
        >
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
