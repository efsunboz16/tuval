/**
 * The site's public address (NEXT_PUBLIC_APP_URL), for absolute links that leave the page:
 * canonical URLs, share cards, structured data. Inlined at build time.
 */
export const SITE_URL = new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000');

export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).toString();
}
