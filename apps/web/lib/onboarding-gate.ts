import { WELCOME_PATH } from './paths';

/**
 * The welcome-step gate in proxy.ts (ARCHITECTURE.md §8.1): which pages stay open to an
 * account that has not finished it, and whether an account has.
 */

/** Pages the step needs or links to: itself, the documents it asks consent for, sign-in. */
const OPEN_PREFIXES = [
  WELCOME_PATH,
  '/kullanim-sartlari',
  '/kvkk',
  '/giris',
  '/kayit',
  '/eposta-dogrula',
  '/sifre-sifirla',
  '/.well-known',
  '/internal',
];

export function opensBeforeOnboarding(pathname: string): boolean {
  return OPEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/**
 * Sessions known to be past the welcome step. It is done once and never undone, so a
 * session is asked about until it is, and then not again. Bounded: a full cache is
 * emptied and refills as people come back.
 */
const onboarded = new Set<string>();
const CACHE_MAX = 10_000;

/**
 * Whether the session in `cookie` belongs to an account that still has the welcome step
 * ahead. Anything else (signed out, expired, the API unreachable) is not this gate's
 * business: the page and the API make their own checks.
 */
export async function onboardingPending(sessionToken: string, cookie: string): Promise<boolean> {
  if (onboarded.has(sessionToken)) return false;
  try {
    const res = await fetch(`${API_URL}/api/v1/me`, {
      headers: { cookie },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const me = (await res.json()) as { onboarded?: unknown };
    if (me.onboarded === false) return true;
    if (onboarded.size >= CACHE_MAX) onboarded.clear();
    onboarded.add(sessionToken);
    return false;
  } catch {
    return false;
  }
}
