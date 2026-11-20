'use client';

import type { ErrorBody } from '@tuval/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { clubPath } from '@/lib/club-paths';

type JoinError = 'banned' | 'tooMany' | 'generic';

async function errorCodeOf(res: Response): Promise<string | null> {
  try {
    return ((await res.json()) as ErrorBody).error.code;
  } catch {
    return null;
  }
}

/**
 * "Kulübe katıl" (ARCHITECTURE.md §8.4): joining is always this explicit press, never
 * opening the page. On success, the club's page.
 */
export function JoinButton({ token, slug }: { token: string; slug: string }) {
  const t = useTranslations('invite');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<JoinError | null>(null);

  async function onJoin() {
    setBusy(true);
    setError(null);
    const res = await api.invites[':token'].accept.$post({ param: { token } });
    if (res.ok) {
      router.push(clubPath((await res.json()).slug));
      router.refresh();
      return;
    }
    const status: number = res.status;
    const code = await errorCodeOf(res);
    if (code === 'CLUB_ALREADY_MEMBER') return router.push(clubPath(slug));
    setBusy(false);
    // The link stopped working since the page was opened: show it as it is now.
    if (status === 410 || status === 404) return router.refresh();
    if (status === 401) return router.refresh();
    setError(code === 'CLUB_MEMBER_BANNED' ? 'banned' : status === 429 ? 'tooMany' : 'generic');
  }

  return (
    <div className="grid gap-3">
      {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
      <Button type="button" size="lg" disabled={busy} onClick={() => void onJoin()}>
        {busy ? t('joining') : t('join')}
      </Button>
    </div>
  );
}
