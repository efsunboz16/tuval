import type { ArtworkImageData, ArtworkVariant } from '@tuval/shared';
import type { CSSProperties } from 'react';
import { thumbHashToDataURL } from 'thumbhash';

import { cn } from '@/lib/utils';

import { FadeInImage } from './fade-in-image';

interface ArtworkImageProps {
  image: ArtworkImageData;
  /** "{title}, {artist}, {technique}" (getArtworkText().alt). Required: artworks are never decorative. */
  alt: string;
  /** The rendered width per breakpoint, as for <img sizes>. Wrong values waste bytes or blur. */
  sizes: string;
  /** For the first works in view (LCP, DESIGN.md §9): loads eagerly with high priority. */
  priority?: boolean;
  className?: string;
  style?: CSSProperties;
}

function srcSet(variants: ArtworkVariant[], format: ArtworkVariant['format']): string {
  return variants
    .filter((variant) => variant.format === format)
    .sort((a, b) => a.width - b.width)
    .map((variant) => `${variant.url} ${variant.width}w`)
    .join(', ');
}

/** Turns the stored base64 ThumbHash into a tiny PNG data URL; null when absent or broken. */
function placeholder(thumbhash: string | null): string | null {
  if (!thumbhash) return null;
  try {
    return thumbHashToDataURL(Uint8Array.from(Buffer.from(thumbhash, 'base64')));
  } catch {
    return null;
  }
}

/**
 * An artwork picture (DESIGN.md §6). The box has the artwork's own proportions
 * before anything loads (no layout shift) and shows the blurred ThumbHash; AVIF
 * or WebP is then picked from the pre-made widths and fades in. Never cropped,
 * corners never rounded. Size it from outside (width, or height in a line hang).
 */
export function ArtworkImage({ image, alt, sizes, priority, className, style }: ArtworkImageProps) {
  const blur = placeholder(image.thumbhash);
  const webp = image.variants.filter((variant) => variant.format === 'webp');
  // The fallback <img src>: a middle size, for browsers that ignore <source>.
  const fallback =
    webp.find((variant) => variant.width >= 1280) ?? webp.at(-1) ?? image.variants.at(-1);

  return (
    <div
      data-slot="artwork-image"
      data-aspect={image.aspectRatio}
      className={cn('relative overflow-hidden rounded-art bg-muted', className)}
      style={{
        aspectRatio: image.aspectRatio,
        ...(blur ? { backgroundImage: `url(${blur})`, backgroundSize: '100% 100%' } : {}),
        ...(!blur && image.dominantColor ? { backgroundColor: image.dominantColor } : {}),
        ...style,
      }}
    >
      <picture>
        <source type="image/avif" srcSet={srcSet(image.variants, 'avif')} sizes={sizes} />
        <source type="image/webp" srcSet={srcSet(image.variants, 'webp')} sizes={sizes} />
        <FadeInImage
          src={fallback?.url}
          alt={alt}
          sizes={sizes}
          width={1000}
          height={Math.round(1000 / image.aspectRatio)}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          draggable={false}
          className="absolute inset-0 size-full object-contain"
        />
      </picture>
    </div>
  );
}
