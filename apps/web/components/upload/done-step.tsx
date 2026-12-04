'use client';

import { type OwnArtwork } from '@tuval/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Button } from '@/components/ui/button';
import { getOwnArtwork } from '@/lib/artwork-upload';
import { artworkPath, portfolioPath } from '@/lib/paths';

/** How often, and for how long, the page follows the work while it is processed. */
const FOLLOW_EVERY_MS = 1500;
const FOLLOW_FOR_MS = 120_000;

/**
 * The work is in: it is being processed into its sizes (a few seconds), then it hangs in
 * the portfolio. The page follows it until it is ready, then shows it as it will hang.
 */
export function DoneStep({
  artwork: added,
  username,
  onAnother,
}: {
  artwork: OwnArtwork;
  username: string;
  onAnother: () => void;
}) {
  const t = useTranslations('webUpload.done');
  const router = useRouter();
  const [artwork, setArtwork] = useState(added);
  const [gaveUp, setGaveUp] = useState(false);
  const settled = artwork.status === 'ready' || artwork.status === 'failed';

  useEffect(() => {
    if (settled) {
      // The panel and the portfolio behind the client cache show it from now on.
      router.refresh();
      return;
    }
    const until = Date.now() + FOLLOW_FOR_MS;
    let timer: ReturnType<typeof setTimeout>;
    const follow = async () => {
      const now = await getOwnArtwork(added.id);
      if (now) setArtwork(now);
      if (now && (now.status === 'ready' || now.status === 'failed')) return;
      if (Date.now() > until) return setGaveUp(true);
      timer = setTimeout(() => void follow(), FOLLOW_EVERY_MS);
    };
    timer = setTimeout(() => void follow(), FOLLOW_EVERY_MS);
    return () => clearTimeout(timer);
  }, [added.id, settled, router]);

  return (
    <div className="grid gap-5">
      <p role="status" className="type-body">
        {artwork.status === 'ready'
          ? t('ready', { title: artwork.title })
          : artwork.status === 'failed'
            ? t('failed')
            : gaveUp
              ? t('slow')
              : t('processing')}
      </p>

      {artwork.status === 'ready' && artwork.image ? (
        <div className="max-w-md">
          <ArtworkImage
            image={artwork.image}
            alt={artwork.title}
            sizes="(min-width: 768px) 28rem, 100vw"
          />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="lg" onClick={onAnother}>
          {t('another')}
        </Button>
        {artwork.status === 'ready' ? (
          <Button asChild variant="outline" size="lg">
            <Link href={artworkPath(username, artwork.slug)}>{t('open')}</Link>
          </Button>
        ) : null}
        <Link href={portfolioPath(username)} className="underline underline-offset-4">
          {t('portfolio')}
        </Link>
        <Link href="/panel/eserler" className="underline underline-offset-4">
          {t('works')}
        </Link>
      </div>
    </div>
  );
}
