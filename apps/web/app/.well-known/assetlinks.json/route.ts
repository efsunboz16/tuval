import { assetLinks } from '@tuval/shared';

import { appLinkFile } from '@/lib/app-links';

/** GET /.well-known/assetlinks.json: App Links and shared sign-ins (Android). */
export function GET(): Promise<Response> {
  return appLinkFile(({ android }) => (android ? assetLinks(android) : null));
}
