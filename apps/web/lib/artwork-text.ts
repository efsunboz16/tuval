import type { ArtworkSummary } from '@tuval/shared';
import { getFormatter, getTranslations } from 'next-intl/server';

/**
 * Wall-label wording for an artwork (DESIGN.md §4), for server components:
 * "Kâğıt üzerine suluboya", "42 × 30 cm" (height first, Turkish number format),
 * the alt text "{title}, {artist}, {technique}". Missing parts are left out.
 */
export async function getArtworkText() {
  const t = await getTranslations('art');
  const format = await getFormatter();

  const cm = (value: number) => format.number(value, { maximumFractionDigits: 1 });

  function technique(artwork: ArtworkSummary): string {
    if (artwork.mediumNote) return artwork.mediumNote;
    const medium = t(`medium.${artwork.medium}`);
    if (!artwork.surface || artwork.surface === 'diger') return medium;
    return t('onSurface', {
      surface: t(`surface.${artwork.surface}`),
      medium: medium.toLocaleLowerCase('tr-TR'),
    });
  }

  function dimensions(artwork: ArtworkSummary): string | null {
    const { heightCm, widthCm, depthCm } = artwork;
    if (heightCm == null || widthCm == null) return null;
    return depthCm == null
      ? t('dimensions', { height: cm(heightCm), width: cm(widthCm) })
      : t('dimensionsWithDepth', { height: cm(heightCm), width: cm(widthCm), depth: cm(depthCm) });
  }

  function artistName(artwork: ArtworkSummary): string {
    return `${artwork.artist.firstName} ${artwork.artist.lastName}`.trim();
  }

  function alt(artwork: ArtworkSummary): string {
    return t('alt', {
      title: artwork.title,
      artist: artistName(artwork),
      technique: technique(artwork),
    });
  }

  return { technique, dimensions, artistName, alt, t };
}

export type ArtworkText = Awaited<ReturnType<typeof getArtworkText>>;
