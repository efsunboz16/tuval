'use client';

import { positionBetween, type OwnArtwork } from '@tuval/shared';
import { PencilIcon } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { api } from '@/lib/api';
import { artworkPath } from '@/lib/paths';

import { ArtworkEditForm } from './artwork-edit-form';
import { moveItem, SortableList } from './sortable-list';

/**
 * /panel/eserler (ROADMAP 4.8): my works in portfolio order. Moving one sends only its
 * new position (fractional index between its new neighbours); editing opens a side sheet.
 */

type Notice =
  | { tone: 'success'; key: 'saved' | 'deleted' | 'moved'; title: string }
  | { tone: 'error'; key: 'moveFailed' | 'deleteFailed' };

/** The smallest drawn variant, for a list thumbnail; never cropped. */
function Thumbnail({ artwork }: { artwork: OwnArtwork }) {
  const variant =
    artwork.image?.variants.find((v) => v.format === 'webp') ?? artwork.image?.variants[0];
  return (
    <div className="flex size-12 shrink-0 items-center justify-center bg-muted sm:size-16">
      {variant && artwork.image ? (
        // A processed variant from our storage; next/image is not used for art.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={variant.url}
          alt={artwork.title}
          loading="lazy"
          className="max-h-full max-w-full object-contain"
          style={{ aspectRatio: artwork.image.aspectRatio }}
        />
      ) : null}
    </div>
  );
}

export function ArtworkManager({ initial, username }: { initial: OwnArtwork[]; username: string }) {
  const t = useTranslations('panelArtworks');
  const [items, setItems] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [editing, setEditing] = useState<OwnArtwork | null>(null);
  const [deleting, setDeleting] = useState<OwnArtwork | null>(null);

  async function move(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return;
    const reordered = moveItem(items, from, to);
    const moved = reordered[to];
    if (!moved) return;
    const position = positionBetween(
      reordered[to - 1]?.position ?? null,
      reordered[to + 1]?.position ?? null,
    );
    const previous = items;
    setItems(reordered.map((item) => (item.id === moved.id ? { ...item, position } : item)));
    setSaving(true);
    setNotice(null);
    try {
      const res = await api.me.artworks.order.$put({ json: [{ artworkId: moved.id, position }] });
      if (!res.ok) throw new Error(String(res.status));
      setNotice({ tone: 'success', key: 'moved', title: moved.title });
    } catch {
      setItems(previous);
      setNotice({ tone: 'error', key: 'moveFailed' });
    } finally {
      setSaving(false);
    }
  }

  async function remove(artwork: OwnArtwork) {
    setNotice(null);
    const res = await api.artworks[':id'].$delete({ param: { id: artwork.id } });
    // Read the status as a plain number: the typed client only knows the documented ones.
    const status: number = res.status;
    if (status === 204 || status === 404) {
      setItems((current) => current.filter((item) => item.id !== artwork.id));
      setNotice({ tone: 'success', key: 'deleted', title: artwork.title });
    } else {
      setNotice({ tone: 'error', key: 'deleteFailed' });
    }
    setDeleting(null);
    setEditing(null);
  }

  return (
    <div className="grid gap-4">
      <div aria-live="polite" className="empty:hidden">
        {notice ? (
          <FormMessage tone={notice.tone}>
            {notice.tone === 'success'
              ? t(`notice.${notice.key}`, { title: notice.title })
              : t(`notice.${notice.key}`)}
          </FormMessage>
        ) : null}
      </div>

      <SortableList
        label={t('listLabel')}
        items={items}
        getId={(item) => item.id}
        getLabel={(item) => item.title}
        disabled={saving}
        onMove={(from, to) => void move(from, to)}
        renderItem={(artwork) => {
          const linked = artwork.status === 'ready' && artwork.visibility !== 'private';
          return (
            <div className="flex items-center gap-3 sm:gap-4">
              <Thumbnail artwork={artwork} />
              <div className="grid min-w-0 flex-1 gap-1">
                {linked ? (
                  <Link
                    href={artworkPath(username, artwork.slug)}
                    className="truncate type-label underline-offset-4 hover:underline"
                  >
                    {artwork.title}
                  </Link>
                ) : (
                  <span className="truncate type-label">{artwork.title}</span>
                )}
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline">{t(`visibility.${artwork.visibility}.short`)}</Badge>
                  {artwork.status === 'ready' ? null : (
                    <Badge variant={artwork.status === 'failed' ? 'strong' : 'default'}>
                      {t(`status.${artwork.status}`)}
                    </Badge>
                  )}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                // An icon on phones (the row has to fit 360px), the word from sm up.
                className="max-sm:size-10 max-sm:px-0"
                aria-label={t('editLabel', { title: artwork.title })}
                onClick={() => setEditing(artwork)}
              >
                <PencilIcon aria-hidden="true" className="sm:hidden" />
                <span className="max-sm:hidden">{t('edit.open')}</span>
              </Button>
            </div>
          );
        }}
      />

      <Sheet open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <SheetContent
          side="right"
          className="overflow-y-auto data-[side=right]:w-[min(100vw,32rem)]"
        >
          {editing ? (
            <>
              <SheetHeader>
                <SheetTitle>{editing.title}</SheetTitle>
                <SheetDescription>{t('edit.description')}</SheetDescription>
              </SheetHeader>
              <div className="px-4 pb-8">
                <ArtworkEditForm
                  key={editing.id}
                  artwork={editing}
                  onSaved={(saved) => {
                    setItems((current) =>
                      current.map((item) => (item.id === saved.id ? saved : item)),
                    );
                    setEditing(null);
                    setNotice({ tone: 'success', key: 'saved', title: saved.title });
                  }}
                  onDelete={() => setDeleting(editing)}
                />
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={deleting !== null} onOpenChange={(open) => (open ? null : setDeleting(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('delete.title', { title: deleting?.title ?? '' })}</DialogTitle>
            <DialogDescription>{t('delete.description')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {t('delete.cancel')}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={() => (deleting ? void remove(deleting) : undefined)}
            >
              {t('delete.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
