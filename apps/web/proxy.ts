import { NextResponse, type NextRequest } from 'next/server';

import { isProtectedPath, signInPathFor } from './lib/paths';

/**
 * Runs before routing. Two jobs:
 * 1. Portfolios live at /@username, served by the /u/[username] route.
 * 2. Optimistic gate for protected routes: no session cookie, straight to sign-in.
 *    This only looks at whether a cookie exists. The real check is requireSession()
 *    in the layout and the API's own authorisation.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith('/@')) {
    const url = request.nextUrl.clone();
    url.pathname = `/u/${pathname.slice(2)}`;
    return NextResponse.rewrite(url);
  }

  if (isProtectedPath(pathname)) {
    const hasSessionCookie = request.cookies
      .getAll()
      .some((cookie) => cookie.name.endsWith('session_token'));
    if (!hasSessionCookie) {
      return NextResponse.redirect(new URL(signInPathFor(pathname + search), request.url));
    }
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
