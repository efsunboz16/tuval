'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';

/**
 * Shares the current page: the system share sheet where there is one (phones),
 * otherwise the link goes to the clipboard and a short note says so.
 */
export function ShareButton({ title }: { title: string }) {
  const t = useTranslations('portfolio');
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = window.location.href;
    if (typeof navigator.share === 'function') {
      // Closing the sheet rejects; nothing to report.
      await navigator.share({ title, url }).catch(() => undefined);
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // No clipboard permission: the address bar still has the link.
    }
  }

  return (
    <div className="flex items-center gap-3">
      <Button type="button" variant="outline" onClick={() => void share()}>
        {t('share')}
      </Button>
      <span role="status" className="type-label-info text-muted-foreground">
        {copied ? t('copied') : null}
      </span>
    </div>
  );
}
