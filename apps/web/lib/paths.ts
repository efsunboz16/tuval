/** Where a signed-in user goes when nothing else was requested. */
export const AFTER_SIGN_IN_PATH = '/';
export const SIGN_IN_PATH = '/giris';
/** The welcome step every new account goes through once (ARCHITECTURE.md §8.1). */
export const WELCOME_PATH = '/hosgeldin';

/** Query parameter carrying the page to return to after signing in. */
export const NEXT_PARAM = 'sonra';

/** Routes that need a session. Checked optimistically in proxy.ts and for real in layouts. */
export const PROTECTED_PREFIXES = [
  '/panel',
  '/hosgeldin',
  '/admin',
  '/onizleme',
  '/kulupler/yeni',
] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Accepts only same-site paths, so `?sonra=` can never send someone to another site.
 * Rejects absolute URLs, protocol-relative URLs (`//evil`) and backslash tricks (`/\evil`).
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== 'string') return AFTER_SIGN_IN_PATH;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return AFTER_SIGN_IN_PATH;
  }
  return value;
}

/**
 * `path` carrying where to go afterwards through sign-up, verification and welcome
 * (an invite link, ROADMAP 6.3). Nothing is added when nothing was requested.
 */
export function withNext(path: string, next: string | undefined): string {
  if (!next || next === AFTER_SIGN_IN_PATH) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}${NEXT_PARAM}=${encodeURIComponent(next)}`;
}

export function signInPathFor(returnTo: string): string {
  return `${SIGN_IN_PATH}?${NEXT_PARAM}=${encodeURIComponent(returnTo)}`;
}

export function portfolioPath(username: string): string {
  return `/@${username}`;
}

/** An artwork's detail page (ROADMAP 4.7): /@username/readable-slug-k3f9. */
export function artworkPath(username: string, slug: string): string {
  return `/@${username}/${slug}`;
}

/** A magazine post (ROADMAP 5.5): /magazin/readable-slug-k3f9. */
export function postPath(slug: string): string {
  return `${MAGAZINE_PATH}/${slug}`;
}

/** The query parameter of a list's plain link to its next page, without the script (LoadMore). */
export const CONTINUE_PARAM = 'devam';

/** The magazine (ROADMAP 5.5). */
export const MAGAZINE_PATH = '/magazin';

/** Search (ROADMAP 5.6). */
export const SEARCH_PATH = '/ara';
