'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordSchema, type ChangePasswordInput } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';

import {
  FormMessage,
  TextField,
  useAuthErrorText,
  useFieldErrorText,
} from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import {
  authClient,
  authErrorKey,
  PASSWORD_RESET_PATH,
  type AuthErrorKey,
} from '@/lib/auth-client';

/** /panel/hesap (ROADMAP 4.8): password, sign-in methods and the deletion request. */

export function ChangePasswordForm() {
  const t = useTranslations('panelAccount.password');
  const fieldError = useFieldErrorText();
  const authError = useAuthErrorText();
  const [state, setState] = useState<'idle' | 'done' | AuthErrorKey>('idle');
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  async function onSubmit(values: ChangePasswordInput) {
    setState('idle');
    const { error } = await authClient.changePassword({ ...values, revokeOtherSessions: true });
    if (error) {
      setState(authErrorKey(error));
      return;
    }
    reset();
    setState('done');
  }

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
    >
      <TextField
        id="current-password"
        type="password"
        label={t('current')}
        autoComplete="current-password"
        error={fieldError(errors.currentPassword?.message)}
        {...register('currentPassword')}
      />
      <TextField
        id="new-password"
        type="password"
        label={t('new')}
        hint={t('newHint')}
        autoComplete="new-password"
        error={fieldError(errors.newPassword?.message)}
        {...register('newPassword')}
      />
      <div aria-live="polite" className="empty:hidden">
        {state === 'done' ? <FormMessage tone="success">{t('changed')}</FormMessage> : null}
        {state !== 'idle' && state !== 'done' ? (
          <FormMessage tone="error">
            {state === 'invalidCredentials' ? t('wrongCurrent') : authError(state)}
          </FormMessage>
        ) : null}
      </div>
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('changing') : t('change')}
        </Button>
      </div>
    </form>
  );
}

/** Accounts made with Google have no password; a reset link lets them set one. */
export function SetPasswordByEmail({ email }: { email: string }) {
  const t = useTranslations('panelAccount.password');
  const authError = useAuthErrorText();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | AuthErrorKey>('idle');

  async function send() {
    setState('sending');
    const { error } = await authClient.requestPasswordReset({
      email,
      redirectTo: PASSWORD_RESET_PATH,
    });
    setState(error ? authErrorKey(error) : 'sent');
  }

  return (
    <div className="grid gap-3">
      <p>{t('noPassword')}</p>
      <div aria-live="polite" className="empty:hidden">
        {state === 'sent' ? <FormMessage tone="success">{t('linkSent')}</FormMessage> : null}
        {state !== 'idle' && state !== 'sending' && state !== 'sent' ? (
          <FormMessage tone="error">{authError(state)}</FormMessage>
        ) : null}
      </div>
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={state === 'sending'}
          onClick={() => void send()}
        >
          {t('sendLink')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Google as a second way in. Removing it is offered only while a password remains, so
 * the account can never be left without a sign-in method (Better Auth refuses that too).
 */
export function GoogleConnection({
  accountId,
  hasPassword,
}: {
  /** The linked Google account; null when Google is not linked. */
  accountId: string | null;
  hasPassword: boolean;
}) {
  const connected = accountId !== null;
  const t = useTranslations('panelAccount.connections');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function link() {
    setPending(true);
    setFailed(false);
    const { error } = await authClient.linkSocial({
      provider: 'google',
      callbackURL: '/panel/hesap',
      errorCallbackURL: '/panel/hesap?hata=google',
    });
    // On success the browser is already on its way to Google.
    if (error) {
      setPending(false);
      setFailed(true);
    }
  }

  async function unlink() {
    if (accountId === null) return;
    setPending(true);
    setFailed(false);
    const { error } = await authClient.unlinkAccount({ accountId });
    setPending(false);
    if (error) setFailed(true);
    else router.refresh();
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3">
        <div className="grid gap-0.5">
          <span className="type-label">Google</span>
          <span className="text-muted-foreground type-label-info">
            {connected ? t('connected') : t('notConnected')}
          </span>
        </div>
        {connected ? (
          hasPassword ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => void unlink()}
            >
              {t('unlink')}
            </Button>
          ) : null
        ) : (
          <Button type="button" variant="outline" disabled={pending} onClick={() => void link()}>
            {t('link')}
          </Button>
        )}
      </div>
      {connected && !hasPassword ? (
        <p className="text-muted-foreground type-label-info">{t('onlyMethod')}</p>
      ) : null}
      <div aria-live="polite" className="empty:hidden">
        {failed ? <FormMessage tone="error">{t('failed')}</FormMessage> : null}
      </div>
    </div>
  );
}

/** Asking for deletion: the username, typed again, confirms it. */
export function DeleteAccount({ username }: { username: string }) {
  const t = useTranslations('panelAccount.deletion');
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'mismatch' | 'failed'>('idle');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState('sending');
    const res = await api.me.delete.$post({ json: { username: typed } });
    if (res.ok) {
      router.refresh();
      return;
    }
    const body = await res.json().catch(() => null);
    const code = body && 'error' in body ? body.error.code : null;
    setState(code === 'DELETION_CONFIRMATION_MISMATCH' ? 'mismatch' : 'failed');
  }

  return (
    <div className="grid gap-3">
      <p>{t('explain')}</p>
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setTyped('');
            setState('idle');
          }
        }}
      >
        <DialogTrigger asChild>
          <Button type="button" variant="outline" className="w-fit text-destructive">
            {t('open')}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <form noValidate className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
            <DialogHeader>
              <DialogTitle>{t('title')}</DialogTitle>
              <DialogDescription>{t('description')}</DialogDescription>
            </DialogHeader>
            <TextField
              id="delete-confirm"
              label={t('confirmLabel', { username })}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              error={state === 'mismatch' ? t('mismatch') : undefined}
              onChange={(event) => setTyped(event.target.value)}
            />
            {state === 'failed' ? <FormMessage tone="error">{t('failed')}</FormMessage> : null}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  {t('cancel')}
                </Button>
              </DialogClose>
              <Button
                type="submit"
                variant="destructive"
                disabled={typed.trim() === '' || state === 'sending'}
              >
                {t('confirm')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Shown while a deletion is pending: when it happens, and the way back. */
export function PendingDeletion({ deletesAt }: { deletesAt: string }) {
  const t = useTranslations('panelAccount.deletion');
  const format = useFormatter();
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle');

  async function cancel() {
    setState('sending');
    const res = await api.me.delete.cancel.$post();
    if (res.ok) {
      router.refresh();
      return;
    }
    setState('failed');
  }

  return (
    <div className="grid gap-3">
      <p>{t('pending', { date: format.dateTime(new Date(deletesAt), { dateStyle: 'long' }) })}</p>
      {state === 'failed' ? <FormMessage tone="error">{t('failed')}</FormMessage> : null}
      <div>
        <Button type="button" disabled={state === 'sending'} onClick={() => void cancel()}>
          {t('restore')}
        </Button>
      </div>
    </div>
  );
}
