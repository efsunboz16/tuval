'use client';

import { useCallback, useState, type ComponentProps } from 'react';

/**
 * The <img> inside ArtworkImage: hidden until decoded, then fades in over `base`
 * (DESIGN.md §6). Images that finished before hydration are caught by the ref.
 * Without scripting the image is shown at once (see globals.css, [data-fade]).
 */
export function FadeInImage({ onLoad, alt, ...props }: ComponentProps<'img'> & { alt: string }) {
  const [loaded, setLoaded] = useState(false);

  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0) setLoaded(true);
  }, []);

  return (
    // eslint-disable-next-line @next/next/no-img-element -- artwork variants are pre-made; next/image is not used (CLAUDE.md)
    <img
      ref={ref}
      alt={alt}
      data-fade=""
      data-loaded={loaded ? '' : undefined}
      onLoad={(event) => {
        setLoaded(true);
        onLoad?.(event);
      }}
      {...props}
    />
  );
}
