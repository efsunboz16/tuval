'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

type Status = 'checking' | 'up' | 'dbDown' | 'down';

async function fetchStatus(): Promise<Exclude<Status, 'checking'>> {
  try {
    const res = await api.health.$get();
    const body = await res.json();
    if (body.ok) return 'up';
    return body.db === 'down' ? 'dbDown' : 'down';
  } catch {
    return 'down';
  }
}

/** Temporary development aid: shows that the browser reaches the API through this origin. */
export function ApiStatus() {
  const t = useTranslations('home.status');
  const [status, setStatus] = useState<Status>('checking');

  const check = useCallback(() => {
    setStatus('checking');
    void fetchStatus().then(setStatus);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-4 type-label-info">
      <span className="opacity-70">{t('label')}</span>
      <span role="status" data-status={status} className="type-label">
        {t(status)}
      </span>
      {status !== 'checking' && status !== 'up' ? (
        <Button type="button" variant="outline" size="sm" onClick={check}>
          {t('retry')}
        </Button>
      ) : null}
    </div>
  );
}
