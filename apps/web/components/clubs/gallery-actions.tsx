'use client';

import type { ArtworkSummary } from '@tuval/shared';
import { CheckIcon, PlusIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * A club gallery's controls (ROADMAP 6.6). Each press is one API call; the gallery is
 * rendered again by the server when the picker closes. The API checks every call.
 */

interface Candidate {
  artwork: ArtworkSummary;
  added: boolean;
  /** "{title}, {artist}, {technique}", made on the server. */
  alt: string;
}

/** The member's own works, each put in or taken out with one press. */
export function GalleryPicker({ slug, items }: { slug: string; items: Candidate[] }) {
  const t = useTranslations('clubs.gallery');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState(
    () => new Set(items.filter((item) => item.added).map((item) => item.artwork.id)),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<'tooMany' | 'generic' | null>(null);
  const [changed, setChanged] = useState(false);

  async function toggle(id: string) {
    setBusy(id);
    setFailed(null);
    const inside = added.has(id);
    const res = inside
      ? await api.clubs[':slug'].artworks[':artworkId'].$delete({
          param: { slug, artworkId: id },
        })
      : await api.clubs[':slug'].artworks.$post({ param: { slug }, json: { artworkId: id } });
    setBusy(null);
    const status: number = res.status;
    if (res.ok || (inside && status === 404)) {
      setAdded((current) => {
        const next = new Set(current);
        if (inside) next.delete(id);
        else next.add(id);
        return next;
      });
      setChanged(true);
      return;
    }
    setFailed(status === 409 || status === 429 ? 'tooMany' : 'generic');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && changed) {
          setChanged(false);
          router.refresh();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button">
          <PlusIcon aria-hidden />
          {t('add')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('pickerTitle')}</DialogTitle>
          <DialogDescription>{t('pickerHint')}</DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <EmptyState>{t('noCandidates')}</EmptyState>
        ) : (
          <ul data-slot="gallery-picker" className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {items.map(({ artwork, alt }) => {
              const inside = added.has(artwork.id);
              return (
                <li key={artwork.id}>
                  <button
                    type="button"
                    aria-pressed={inside}
                    aria-label={t(inside ? 'takeOutName' : 'putInName', { title: artwork.title })}
                    disabled={busy !== null}
                    onClick={() => void toggle(artwork.id)}
                    className={cn(
                      'group grid w-full gap-2 rounded-control p-1 text-left focus-visible:focus-ring disabled:opacity-60',
                    )}
                  >
                    <span
                      className={cn(
                        'relative grid aspect-square place-items-center border bg-titanyum p-[8%] dark:bg-gece-paspartu',
                        inside ? 'border-foreground' : 'border-border',
                      )}
                    >
                      <ArtworkImage
                        image={artwork.image}
                        alt={alt}
                        sizes="(min-width: 640px) 14rem, 42vw"
                        className={artwork.image.aspectRatio >= 1 ? 'w-full' : 'h-full'}
                      />
                      {inside ? (
                        <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-foreground text-background">
                          <CheckIcon aria-hidden className="size-4" />
                        </span>
                      ) : null}
                    </span>
                    <span className="truncate type-label">{artwork.title}</span>
                    <span className="type-label-info text-muted-foreground">
                      {busy === artwork.id
                        ? t('saving')
                        : inside
                          ? t('inGallery')
                          : t('notInGallery')}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {failed ? (
          <p role="alert" className="type-label-info text-destructive">
            {t(`errors.${failed}`)}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Takes a work out of the gallery: the artist's own, or anyone's for the club's admins. */
export function RemoveFromGallery({
  slug,
  artworkId,
  title,
}: {
  slug: string;
  artworkId: string;
  title: string;
}) {
  const t = useTranslations('clubs.gallery');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function remove() {
    setBusy(true);
    setFailed(false);
    const res = await api.clubs[':slug'].artworks[':artworkId'].$delete({
      param: { slug, artworkId },
    });
    setBusy(false);
    const status: number = res.status;
    if (res.ok || status === 404) return router.refresh();
    setFailed(true);
  }

  return (
    <div className="grid justify-items-start gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ml-2"
        aria-label={t('takeOutName', { title })}
        disabled={busy}
        onClick={() => void remove()}
      >
        {busy ? t('saving') : t('takeOut')}
      </Button>
      {failed ? (
        <p role="alert" className="type-label-info text-destructive">
          {t('errors.generic')}
        </p>
      ) : null}
    </div>
  );
}
