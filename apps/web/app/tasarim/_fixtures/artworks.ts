import { ARTWORK_IMAGE_FORMATS, ARTWORK_VARIANT_WIDTHS, type ArtworkSummary } from '@tuval/shared';

import manifest from './art/manifest.json';

/**
 * Made-up artworks for the development pages. The pictures are abstract shapes
 * drawn by `pnpm --filter @tuval/api dev:art-fixtures`; the artists are fictional.
 * Served by app/tasarim/eser/[file]/route.ts.
 */

type Details = Omit<ArtworkSummary, 'id' | 'slug' | 'image'>;

const elif = { username: 'elif.aydin', firstName: 'Elif', lastName: 'Aydın' };
const deniz = { username: 'denizkaya', firstName: 'Deniz', lastName: 'Kaya' };
const ozge = { username: 'ozge.cinar', firstName: 'Özge', lastName: 'Çınar' };

const none = { mediumNote: null, depthCm: null };

const DETAILS: Record<string, Details> = {
  'iki-alan': {
    ...none,
    title: 'İki Alan',
    year: 2026,
    medium: 'akrilik',
    surface: 'tuval',
    heightCm: 80,
    widthCm: 60,
    artist: elif,
  },
  kiyi: {
    ...none,
    title: 'Kıyı, Öğleden Sonra',
    year: 2025,
    medium: 'suluboya',
    surface: 'kagit',
    heightCm: 29.7,
    widthCm: 42,
    artist: deniz,
  },
  daire: {
    ...none,
    title: 'Daire Çalışması',
    year: 2026,
    medium: 'murekkep',
    surface: 'kagit',
    heightCm: 21,
    widthCm: 21,
    artist: ozge,
  },
  'dikey-ritim': {
    ...none,
    title: 'Dikey Ritim',
    year: null,
    medium: 'guaj',
    surface: 'karton',
    heightCm: 100,
    widthCm: 50,
    artist: elif,
  },
  panorama: {
    ...none,
    title: 'Şehir Işıkları',
    year: 2024,
    medium: 'kolaj',
    surface: null,
    heightCm: 30,
    widthCm: 96,
    depthCm: 2.5,
    artist: deniz,
  },
  izgara: {
    ...none,
    title: 'Izgara No. 3',
    year: 2026,
    medium: 'karisik',
    mediumNote: 'Linol baskı, el boyaması',
    surface: 'kagit',
    heightCm: 24,
    widthCm: 30,
    artist: ozge,
  },
  gece: {
    ...none,
    title: 'Gece Bahçesi',
    year: 2025,
    medium: 'yagli_boya',
    surface: 'ahsap',
    heightCm: 50,
    widthCm: 40,
    artist: elif,
  },
  katmanlar: {
    ...none,
    title: 'Katmanlar',
    year: 2026,
    medium: 'pastel',
    surface: 'kagit',
    heightCm: null,
    widthCm: null,
    artist: deniz,
  },
};

export const FIXTURE_ARTWORKS: ArtworkSummary[] = manifest.map((entry, index) => {
  const details = DETAILS[entry.slug];
  if (!details) throw new Error(`No details for fixture ${entry.slug}`);
  return {
    ...details,
    // Stable, valid UUIDs: the index in the last block.
    id: `00000000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
    slug: entry.slug,
    image: {
      aspectRatio: entry.aspectRatio,
      thumbhash: entry.thumbhash,
      dominantColor: entry.dominantColor,
      variants: ARTWORK_VARIANT_WIDTHS.flatMap((width) =>
        ARTWORK_IMAGE_FORMATS.map((format) => ({
          width,
          format,
          url: `/tasarim/eser/${entry.slug}-w${width}.${format}`,
        })),
      ),
    },
  };
});

/** Made-up artists for the inventory card samples. */
export const FIXTURE_PROFILES = [
  {
    username: elif.username,
    name: `${elif.firstName} ${elif.lastName}`,
    initials: 'EA',
    title: 'İllüstratör, Ankara',
    technique: 'Suluboya',
    club: 'Resim Kulübü',
  },
  {
    username: deniz.username,
    name: `${deniz.firstName} ${deniz.lastName}`,
    initials: 'DK',
    title: 'Resim öğrencisi',
    technique: null,
    club: null,
  },
] as const;
