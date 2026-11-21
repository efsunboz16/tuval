import { NextResponse, type NextRequest } from 'next/server';

import { onboardingPending, opensBeforeOnboarding } from './lib/onboarding-gate';
import { isProtectedPath, signInPathFor, WELCOME_PATH, withNext } from './lib/paths';

/**
 * Runs before routing, on every page request, client-side navigations included. Jobs:
 * 1. Portfolios live at /@username, served by the /u/[username] route.
 * 2. Optimistic gate for protected routes: no session cookie, straight to sign-in.
 *    This only looks at whether a cookie exists. The real check is requireSession()
 *    in the layout and the API's own authorisation.
 * 3. The welcome step first (ARCHITECTURE.md §8.1): a signed-in account that has not
 *    finished it is sent back to it from any page. Layouts cannot do this, as they do not
 *    run again on a client-side navigation. The API refuses such accounts on its own
 *    (ONBOARDING_REQUIRED); this keeps the site from looking open to them.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const sessionCookie = request.cookies
    .getAll()
    .find((cookie) => cookie.name.endsWith('session_token'));

  if (sessionCookie && !opensBeforeOnboarding(pathname)) {
    if (await onboardingPending(sessionCookie.value, request.headers.get('cookie') ?? '')) {
      return NextResponse.redirect(new URL(withNext(WELCOME_PATH, pathname + search), request.url));
    }
  }

  if (pathname.startsWith('/@')) {
    const url = request.nextUrl.clone();
    url.pathname = `/u/${pathname.slice(2)}`;
    return NextResponse.rewrite(url);
  }

  if (isProtectedPath(pathname) && !sessionCookie) {
    return NextResponse.redirect(new URL(signInPathFor(pathname + search), request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Portfolios first: usernames may contain dots (efsun.yilmaz), which the file rule
    // below would mistake for an extension.
    '/@:username',
    '/@:username/:slug',
    // Everything except the API proxy, Next internals and files with an extension.
    '/((?!api/|_next/|.*\\.[a-zA-Z0-9]+$).*)',
  ],
};
