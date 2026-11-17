import { IBM_Plex_Mono, Newsreader, Schibsted_Grotesk } from 'next/font/google';

// Self-hosted at build time by next/font (DESIGN.md §3.1). `latin-ext` carries
// ğ Ğ ı İ ş Ş. The CSS variables are read by --font-sans/-serif/-mono in
// @tuval/tokens/theme.css, so the classes must sit on <html> (:root).

/** Interface, headings, navigation. Used on every page, so it is preloaded. */
export const schibsted = Schibsted_Grotesk({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-schibsted',
  display: 'swap',
});

/** Magazine body, artwork titles (italic), quotes. Only some pages use it. */
export const newsreader = Newsreader({
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  variable: '--font-newsreader',
  display: 'swap',
  preload: false,
});

/** Meta information only: dates, dimensions, inventory-card field names. */
export const plexMono = IBM_Plex_Mono({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
  preload: false,
});

export const fontVariables = [schibsted.variable, newsreader.variable, plexMono.variable].join(' ');
