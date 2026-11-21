import type { ArtworkSummary } from '@tuval/shared';

import { t } from '@/i18n';

// Wall-label wording (DESIGN.md §4), the same rules as the web's lib/artwork-text.ts:
// "Kâğıt üzerine suluboya", "42 × 30 cm" (height first, Turkish number format), and the
// alt text "{title}, {artist}, {technique}". Missing parts are left out.

const cmFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const cm = (value: number) => cmFormat.format(value);

export function technique(artwork: ArtworkSummary): string {
  if (artwork.mediumNote) return artwork.mediumNote;
  const medium = t(`art.medium.${artwork.medium}`);
  if (!artwork.surface || artwork.surface === 'diger') return medium;
  return t('art.onSurface', {
    surface: t(`art.surface.${artwork.surface}`),
    medium: medium.toLocaleLowerCase('tr-TR'),
  });
}

export function dimensions(artwork: ArtworkSummary): string | null {
  const { heightCm, widthCm, depthCm } = artwork;
  if (heightCm == null || widthCm == null) return null;
  return depthCm == null
    ? t('art.dimensions', { height: cm(heightCm), width: cm(widthCm) })
    : t('art.dimensionsWithDepth', {
        height: cm(heightCm),
        width: cm(widthCm),
        depth: cm(depthCm),
      });
}

export function artistName(artwork: Pick<ArtworkSummary, 'artist'>): string {
  return `${artwork.artist.firstName} ${artwork.artist.lastName}`.trim();
}

export function altText(artwork: ArtworkSummary): string {
  return t('art.alt', {
    title: artwork.title,
    artist: artistName(artwork),
    technique: technique(artwork),
  });
}
