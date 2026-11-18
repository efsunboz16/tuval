import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import {
  ChangePasswordForm,
  DeleteAccount,
  GoogleConnection,
  PendingDeletion,
  SetPasswordByEmail,
} from '@/components/panel/account-settings';
import { FormMessage } from '@/components/auth/fields';
import { googleSignInEnabled, loadSignInMethods } from '@/lib/panel';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panelAccount');
  return { title: t('title') };
}

// /panel/hesap (ROADMAP 4.8): email, password, sign-in methods and the deletion request.
export default async function PanelAccountPage({ searchParams }: PageProps<'/panel/hesap'>) {
  const t = await getTranslations('panelAccount');
  const me = await requireSession('/panel/hesap');
  const methods = await loadSignInMethods();
  const { hata } = await searchParams;
  const google = googleSignInEnabled();

  return (
    <>
      <div className="grid gap-2">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="text-muted-foreground">{t('email', { email: me.user.email })}</p>
      </div>

      <section aria-labelledby="account-password" className="grid gap-4 border-t pt-6">
        <h2 id="account-password" className="type-h4">
          {t('password.heading')}
        </h2>
        {methods.password ? <ChangePasswordForm /> : <SetPasswordByEmail email={me.user.email} />}
      </section>

      {google || methods.googleAccountId ? (
        <section aria-labelledby="account-connections" className="grid gap-4 border-t pt-6">
          <h2 id="account-connections" className="type-h4">
            {t('connections.heading')}
          </h2>
          {hata === 'google' ? (
            <FormMessage tone="error">{t('connections.failed')}</FormMessage>
          ) : null}
          <GoogleConnection accountId={methods.googleAccountId} hasPassword={methods.password} />
        </section>
      ) : null}

      <section aria-labelledby="account-deletion" className="grid gap-4 border-t pt-6">
        <h2 id="account-deletion" className="type-h4">
          {t('deletion.heading')}
        </h2>
        {me.user.status === 'pending_deletion' && me.user.deletesAt ? (
          <PendingDeletion deletesAt={me.user.deletesAt} />
        ) : me.user.status === 'active' ? (
          <DeleteAccount username={me.profile.username} />
        ) : (
          <p>{t('deletion.unavailable')}</p>
        )}
      </section>
    </>
  );
}
