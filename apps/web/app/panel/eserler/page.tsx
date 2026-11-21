import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { ArtworkManager } from '@/components/panel/artwork-manager';
import { AddArtworkButton } from '@/components/upload/add-artwork-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { loadOwnArtworks } from '@/lib/panel';
import { requireSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panelArtworks');
  return { title: t('title') };
}

// /panel/eserler (ROADMAP 4.8): order, label and visibility of every work.
export default async function PanelArtworksPage() {
  const t = await getTranslations('panelArtworks');
  const { profile } = await requireSession('/panel/eserler');
  const artworks = await loadOwnArtworks();

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="type-h2">{t('title')}</h1>
          <p className="text-muted-foreground">{t('intro')}</p>
        </div>
        {artworks.length === 0 ? null : <AddArtworkButton variant="outline" />}
      </div>
      {artworks.length === 0 ? (
        <EmptyState action={<AddArtworkButton />}>{t('empty')}</EmptyState>
      ) : (
        <ArtworkManager initial={artworks} username={profile.username} />
      )}
    </>
  );
}
