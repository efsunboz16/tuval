import { appleAppSiteAssociation } from '@tuval/shared';

import { appLinkFile } from '@/lib/app-links';

/** GET /.well-known/apple-app-site-association: Universal Links and shared sign-ins (iOS). */
export function GET(): Promise<Response> {
  return appLinkFile(({ iosAppIds }) =>
    iosAppIds.length > 0 ? appleAppSiteAssociation(iosAppIds) : null,
  );
}
