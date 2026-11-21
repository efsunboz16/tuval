import { cn } from '@/lib/utils';

/** "Çizgi Atölyesi" → "ÇA": the stand-in until a logo is uploaded. */
export function clubInitials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const letters = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('');
  return letters.toLocaleUpperCase('tr-TR') || '?';
}

/**
 * A club's logo: a processed 512 px square WebP from our storage (cropping is allowed for
 * logos), or its initials on gesso. Decorative where the name stands beside it.
 */
export function ClubLogo({
  name,
  logoUrl,
  alt = '',
  className,
  small = false,
}: {
  name: string;
  logoUrl: string | null;
  alt?: string;
  className?: string;
  /** A mark of 24–32 px beside a line of text: the initials shrink to fit. */
  small?: boolean;
}) {
  return (
    <span
      data-slot="club-logo"
      className={cn(
        'grid aspect-square shrink-0 place-items-center overflow-hidden border border-cetvel bg-gesso',
        className,
      )}
    >
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt={alt} width={512} height={512} className="size-full object-cover" />
      ) : (
        <span
          aria-hidden
          className={cn(
            small ? 'text-[0.625rem] leading-none font-semibold' : 'type-title',
            'text-muted-foreground',
          )}
        >
          {clubInitials(name)}
        </span>
      )}
    </span>
  );
}
