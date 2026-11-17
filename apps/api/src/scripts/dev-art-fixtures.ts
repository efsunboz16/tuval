/**
 * Generates the abstract artworks the development pages show (/tasarim) until real
 * seed data exists (ROADMAP 3.5, 3.6). Every picture is drawn here from shapes and
 * noise: no real person, no third-party image. Writes AVIF and WebP at the
 * artwork variant widths, plus a JSON manifest with ThumbHash, dominant colour and
 * aspect ratio, into apps/web/app/tasarim/_fixtures/art/.
 *
 *   pnpm --filter @tuval/api dev:art-fixtures
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
import { rgbaToThumbHash } from 'thumbhash';

const OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../web/app/tasarim/_fixtures/art',
);
const WIDTHS = [320, 640, 1280, 2048] as const;

interface Fixture {
  slug: string;
  aspectRatio: number;
  draw: (w: number, h: number) => string;
}

// Pigment colours, the same family as the palette (DESIGN.md §1).
const C = {
  gesso: '#ECEAE2',
  kagit: '#F2EDE1',
  payne: '#28303B',
  prusya: '#16324A',
  kadmiyum: '#E9B02B',
  okr: '#C9A867',
  venedik: '#8E3B33',
  viridyan: '#1F4A41',
  adacayi: '#AEB8A6',
  lacivert: '#2B3F7A',
  gul: '#C98A86',
  kursun: '#4B5058',
};

/** Paper grain over everything, so flat fields read as paint on a surface. */
function grain(id: string, opacity = 0.18): string {
  return `
    <filter id="${id}" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/>
      <feColorMatrix values="0 0 0 0 0.2  0 0 0 0 0.18  0 0 0 0 0.15  0 0 0 ${opacity} 0"/>
    </filter>`;
}

/** Soft, watercolour-like edges. */
function bleed(id: string, scale: number): string {
  return `
    <filter id="${id}">
      <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="3"/>
      <feDisplacementMap in="SourceGraphic" scale="${scale}"/>
      <feGaussianBlur stdDeviation="${scale / 18}"/>
    </filter>`;
}

function svg(w: number, h: number, defs: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>${defs}${grain('g')}</defs>
    ${body}
    <rect width="${w}" height="${h}" filter="url(#g)"/>
  </svg>`;
}

const FIXTURES: Fixture[] = [
  {
    // Two colour fields on a warm ground, portrait.
    slug: 'iki-alan',
    aspectRatio: 0.75,
    draw: (w, h) =>
      svg(
        w,
        h,
        bleed('b', w * 0.03),
        `<rect width="${w}" height="${h}" fill="${C.okr}"/>
         <rect x="${w * 0.1}" y="${h * 0.08}" width="${w * 0.8}" height="${h * 0.48}" fill="${C.venedik}" filter="url(#b)"/>
         <rect x="${w * 0.1}" y="${h * 0.62}" width="${w * 0.8}" height="${h * 0.3}" fill="${C.prusya}" opacity="0.92" filter="url(#b)"/>`,
      ),
  },
  {
    // Wide landscape: horizon bands.
    slug: 'kiyi',
    aspectRatio: 1.45,
    draw: (w, h) =>
      svg(
        w,
        h,
        bleed('b', w * 0.02),
        `<rect width="${w}" height="${h}" fill="${C.kagit}"/>
         <rect y="${h * 0.12}" width="${w}" height="${h * 0.34}" fill="${C.adacayi}" filter="url(#b)"/>
         <rect y="${h * 0.5}" width="${w}" height="${h * 0.08}" fill="${C.lacivert}" opacity="0.85" filter="url(#b)"/>
         <rect y="${h * 0.6}" width="${w}" height="${h * 0.3}" fill="${C.okr}" opacity="0.7" filter="url(#b)"/>
         <circle cx="${w * 0.72}" cy="${h * 0.26}" r="${h * 0.07}" fill="${C.kadmiyum}" filter="url(#b)"/>`,
      ),
  },
  {
    // Square: a circle and a line, ink on paper.
    slug: 'daire',
    aspectRatio: 1,
    draw: (w, h) =>
      svg(
        w,
        h,
        bleed('b', w * 0.015),
        `<rect width="${w}" height="${h}" fill="${C.gesso}"/>
         <circle cx="${w * 0.45}" cy="${h * 0.48}" r="${w * 0.28}" fill="none" stroke="${C.payne}" stroke-width="${w * 0.035}" filter="url(#b)"/>
         <line x1="${w * 0.12}" y1="${h * 0.84}" x2="${w * 0.9}" y2="${h * 0.8}" stroke="${C.venedik}" stroke-width="${w * 0.012}" filter="url(#b)"/>`,
      ),
  },
  {
    // Tall: stacked stripes, like a hanging scroll.
    slug: 'dikey-ritim',
    aspectRatio: 0.5,
    draw: (w, h) => {
      const colours = [C.prusya, C.adacayi, C.kadmiyum, C.viridyan, C.gul, C.payne];
      const stripes = colours
        .map(
          (fill, i) =>
            `<rect x="${w * 0.14}" y="${h * (0.06 + i * 0.15)}" width="${w * 0.72}" height="${h * 0.11}" fill="${fill}" filter="url(#b)"/>`,
        )
        .join('');
      return svg(
        w,
        h,
        bleed('b', w * 0.025),
        `<rect width="${w}" height="${h}" fill="${C.kagit}"/>${stripes}`,
      );
    },
  },
  {
    // Panorama: a long, low skyline of blocks.
    slug: 'panorama',
    aspectRatio: 3.2,
    draw: (w, h) => {
      const blocks = Array.from({ length: 14 }, (_, i) => {
        const bw = w / 16;
        const bh = h * (0.25 + ((i * 37) % 50) / 100);
        const fill = [C.kursun, C.payne, C.prusya, C.viridyan][i % 4];
        return `<rect x="${w * 0.03 + i * bw * 1.08}" y="${h * 0.86 - bh}" width="${bw}" height="${bh}" fill="${fill}" filter="url(#b)"/>`;
      }).join('');
      return svg(
        w,
        h,
        bleed('b', h * 0.03),
        `<rect width="${w}" height="${h}" fill="${C.gul}"/>
         <rect width="${w}" height="${h * 0.5}" fill="${C.kadmiyum}" opacity="0.55"/>${blocks}`,
      );
    },
  },
  {
    // Landscape: a grid of small marks, like a print.
    slug: 'izgara',
    aspectRatio: 1.25,
    draw: (w, h) => {
      const marks: string[] = [];
      for (let row = 0; row < 6; row += 1) {
        for (let col = 0; col < 8; col += 1) {
          const fill = (row + col) % 5 === 0 ? C.venedik : C.lacivert;
          marks.push(
            `<rect x="${w * (0.08 + col * 0.108)}" y="${h * (0.1 + row * 0.135)}" width="${w * 0.07}" height="${h * 0.09}" fill="${fill}" opacity="${0.55 + ((row * col) % 4) * 0.12}" filter="url(#b)"/>`,
          );
        }
      }
      return svg(
        w,
        h,
        bleed('b', w * 0.008),
        `<rect width="${w}" height="${h}" fill="${C.gesso}"/>${marks.join('')}`,
      );
    },
  },
  {
    // Portrait: a dark night field with one light.
    slug: 'gece',
    aspectRatio: 0.8,
    draw: (w, h) =>
      svg(
        w,
        h,
        bleed('b', w * 0.05),
        `<rect width="${w}" height="${h}" fill="${C.prusya}"/>
         <rect x="${w * 0.08}" y="${h * 0.55}" width="${w * 0.84}" height="${h * 0.38}" fill="${C.viridyan}" filter="url(#b)"/>
         <circle cx="${w * 0.3}" cy="${h * 0.28}" r="${w * 0.09}" fill="${C.kagit}" filter="url(#b)"/>`,
      ),
  },
  {
    // Slightly tall: overlapping washes.
    slug: 'katmanlar',
    aspectRatio: 0.7,
    draw: (w, h) =>
      svg(
        w,
        h,
        bleed('b', w * 0.06),
        `<rect width="${w}" height="${h}" fill="${C.kagit}"/>
         <ellipse cx="${w * 0.4}" cy="${h * 0.38}" rx="${w * 0.34}" ry="${h * 0.24}" fill="${C.gul}" opacity="0.8" filter="url(#b)"/>
         <ellipse cx="${w * 0.6}" cy="${h * 0.58}" rx="${w * 0.3}" ry="${h * 0.22}" fill="${C.adacayi}" opacity="0.75" filter="url(#b)"/>
         <ellipse cx="${w * 0.45}" cy="${h * 0.76}" rx="${w * 0.25}" ry="${h * 0.1}" fill="${C.lacivert}" opacity="0.6" filter="url(#b)"/>`,
      ),
  },
];

function hex(n: number): string {
  return n.toString(16).padStart(2, '0').toUpperCase();
}

async function build(fixture: Fixture) {
  const largest = WIDTHS.at(-1) ?? 2048;
  const height = Math.round(largest / fixture.aspectRatio);
  const master = await sharp(Buffer.from(fixture.draw(largest, height)))
    .png()
    .toBuffer();

  for (const width of WIDTHS) {
    const resized = sharp(master).resize({ width });
    await resized
      .clone()
      .avif({ quality: 55 })
      .toFile(path.join(OUT_DIR, `${fixture.slug}-w${width}.avif`));
    await resized
      .clone()
      .webp({ quality: 80 })
      .toFile(path.join(OUT_DIR, `${fixture.slug}-w${width}.webp`));
  }

  const small = await sharp(master)
    .resize({ width: 100, height: 100, fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const thumbhash = Buffer.from(
    rgbaToThumbHash(small.info.width, small.info.height, small.data),
  ).toString('base64');
  const { dominant } = await sharp(master).stats();

  return {
    slug: fixture.slug,
    aspectRatio: fixture.aspectRatio,
    thumbhash,
    dominantColor: `#${hex(dominant.r)}${hex(dominant.g)}${hex(dominant.b)}`,
  };
}

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });
const manifest = [];
for (const fixture of FIXTURES) {
  manifest.push(await build(fixture));
  console.log(`drew ${fixture.slug}`);
}
await writeFile(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${manifest.length} artworks to ${OUT_DIR}`);
