'use client';

import { StarIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

/**
 * "Seçkiye al" / "Seçkiden çıkar" (ROADMAP 6.9), for platform editors and admins on a
 * work's or post's page and in /admin/secki. The API checks the role again.
 */
export function FeatureToggle({
  type,
  id,
  featured,
}: {
  type: 'artwork' | 'post';
  id: string;
  featured: boolean;
}) {
  const t = useTranslations('admin.feature');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState(featured);

  async function toggle() {
    setBusy(true);
    setFailed(false);
    const route =
      type === 'artwork' ? api.admin.artworks[':id'].feature : api.admin.posts[':id'].feature;
    const res = state
      ? await route.$delete({ param: { id } })
      : await route.$put({ param: { id } });
    setBusy(false);
    if (!res.ok) {
      setFailed(true);
      return;
    }
    setState(!state);
    router.refresh();
  }

  return (
    <span className="inline-grid gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-pressed={state}
        disabled={busy}
        onClick={() => void toggle()}
        data-slot="feature-toggle"
      >
        <StarIcon aria-hidden className={state ? 'fill-current' : undefined} />
        {state ? t('remove') : t('add')}
      </Button>
      {failed ? (
        <span role="alert" className="type-label-info text-destructive">
          {t('failed')}
        </span>
      ) : null}
    </span>
  );
}
