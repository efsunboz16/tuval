/**
 * Site-wide navigation (DESIGN.md §5.3). Some destinations are built in later
 * phases (Keşfet 5.4, Magazin 5.5, Ara 5.6, Kulüpler 6.2, Yarışmalar 6.7, legal
 * pages 10.5); the links stay in place so the shell does not change when they land.
 */
export const MAIN_NAV = [
  { href: '/kesfet', label: 'explore' },
  { href: '/magazin', label: 'magazine' },
  { href: '/yarismalar', label: 'competitions' },
  { href: '/kulupler', label: 'clubs' },
] as const;

export { SEARCH_PATH } from '@/lib/paths';

export const FOOTER_NAV = [
  { href: '/hakkinda', label: 'about' },
  { href: '/kvkk', label: 'privacy' },
  { href: '/gizlilik', label: 'privacyPolicy' },
  { href: '/kullanim-sartlari', label: 'terms' },
  { href: '/cerezler', label: 'cookies' },
  { href: '/uygulama', label: 'getApp' },
] as const;

/** Panel sections (ROADMAP 4.8). `exact` marks the overview, which owns only /panel itself. */
export const PANEL_NAV = [
  { href: '/panel', label: 'overview', exact: true },
  { href: '/panel/eserler', label: 'artworks', exact: false },
  { href: '/panel/bildirimler', label: 'notifications', exact: false },
  { href: '/panel/portfolyo', label: 'portfolio', exact: false },
  { href: '/panel/profil', label: 'profile', exact: false },
  { href: '/panel/hesap', label: 'account', exact: false },
] as const;

/** Whether `href` is the current section: the page itself or, unless `exact`, one below it. */
export function isCurrentPath(pathname: string, href: string, exact = false): boolean {
  if (pathname === href) return true;
  return !exact && pathname.startsWith(`${href}/`);
}

/** The in-app notifications (ROADMAP 6.8). */
export const NOTIFICATIONS_PATH = '/panel/bildirimler';
