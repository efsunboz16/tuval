'use client';

import { HeartIcon } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

interface LikeButtonProps {
  artworkId: string;
  initialLiked: boolean;
  initialCount: number;
  /** Signed out: a link to sign in that comes back here. */
  signInHref: string | null;
  /** Artists cannot like their own work; they see the count only. */
  isOwner: boolean;
}

/**
 * Like / unlike (ARCHITECTURE.md §7). Optimistic: the heart and count change at once and
 * go back if the API says no. The heart scales once when liked (DESIGN.md §7.2-5; the
 * animation is dropped under reduced motion by the global rule).
 */
export function LikeButton({
  artworkId,
  initialLiked,
  initialCount,
  signInHref,
  isOwner,
}: LikeButtonProps) {
  const t = useTranslations('artworkPage.like');
  const [state, setState] = useState({ liked: initialLiked, count: initialCount });
  const [pending, setPending] = useState(false);
  const countText = t('count', { count: state.count });

  if (isOwner) {
    return (
      <p className="flex h-10 items-center gap-2 type-label text-muted-foreground">
        <HeartIcon aria-hidden className="size-4" />
        {countText}
      </p>
    );
  }

  const heart = (
    <HeartIcon
      aria-hidden
      className={cn(
        'size-4',
        state.liked && 'fill-current motion-safe:animate-[like-pop_var(--duration-base)_ease-out]',
      )}
    />
  );

  if (signInHref) {
    return (
      <Link href={signInHref} className={cn(buttonVariants({ variant: 'outline' }))}>
        {heart}
        <span>{t('signIn')}</span>
        <span className="text-muted-foreground">{state.count}</span>
      </Link>
    );
  }

  async function toggle() {
    const before = state;
    const liked = !before.liked;
    setPending(true);
    setState({ liked, count: Math.max(0, before.count + (liked ? 1 : -1)) });
    try {
      const route = api.artworks[':id'].like;
      const res = liked
        ? await route.$post({ param: { id: artworkId } })
        : await route.$delete({ param: { id: artworkId } });
      if (!res.ok) throw new Error(`like failed with ${res.status}`);
      const body = await res.json();
      setState({ liked: body.liked, count: body.likeCount });
    } catch {
      setState(before);
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      aria-pressed={state.liked}
      disabled={pending}
      onClick={() => void toggle()}
      className={cn(buttonVariants({ variant: 'outline' }))}
    >
      {heart}
      {/* Named "Beğen, 3 beğeni": the visible count is part of the name (WCAG 2.5.3). */}
      <span className="sr-only">{t('action')}, </span>
      <span>{state.count}</span>
      <span className="sr-only"> {t('unit', { count: state.count })}</span>
    </button>
  );
}
