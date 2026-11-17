import { getTranslations } from 'next-intl/server';

import { cn } from '@/lib/utils';

import { ShareButton } from '@/components/share-button';
import type { BlockProps, PortfolioContext } from './types';

const LAYOUT = {
  'portrait-left': 'sm:flex-row sm:items-end',
  'portrait-right': 'sm:flex-row-reverse sm:items-end sm:text-right',
  centered: 'items-center text-center',
} as const;

/** Name, title and city beside the portrait (DESIGN.md §5.3, portfolio). Read from the profile. */
export async function HeroBlock({
  props,
  context,
}: {
  props: BlockProps<'Hero'>;
  context: PortfolioContext;
}) {
  const t = await getTranslations('portfolio');
  const { profile } = context;
  const name = `${profile.firstName} ${profile.lastName}`.trim();
  const initials = `${profile.firstName.at(0) ?? ''}${profile.lastName.at(0) ?? ''}`;
  const subtitle = [profile.title, profile.city].filter(Boolean).join(', ');

  return (
    <header
      data-block="Hero"
      className={cn(
        'mx-auto flex w-full max-w-page flex-col gap-6 px-(--page-margin) pt-10 sm:gap-10 lg:pt-16',
        LAYOUT[props.layout],
      )}
    >
      {profile.avatarUrl ? (
        // Already a processed 512 px WebP from our storage; next/image is not used for it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={profile.avatarUrl}
          alt={t('avatarAlt', { name })}
          width={160}
          height={160}
          className="size-28 shrink-0 rounded-full object-cover sm:size-40"
        />
      ) : (
        <div
          aria-hidden
          className="grid size-28 shrink-0 place-items-center rounded-full bg-muted type-h2 sm:size-40"
        >
          {initials}
        </div>
      )}
      <div className="grid min-w-0 gap-3">
        <h1 className="type-display text-balance break-words">{name}</h1>
        {subtitle ? <p className="type-h3 text-muted-foreground">{subtitle}</p> : null}
        <div className={cn('pt-2', props.layout === 'centered' && 'justify-self-center')}>
          <ShareButton title={name} />
        </div>
      </div>
    </header>
  );
}
