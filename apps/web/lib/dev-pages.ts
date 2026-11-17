/**
 * Development-only pages (/tasarim and its fixture images). Always on in
 * development; in a production build only with DEV_PAGES=true, which CI sets so
 * the end-to-end tests can reach them. A real deployment never sets it.
 */
export function devPagesEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.DEV_PAGES === 'true';
}
