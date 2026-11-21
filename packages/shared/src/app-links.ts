import { z } from 'zod';

/**
 * Universal Links (iOS) and App Links (Android), ROADMAP 7.4, ARCHITECTURE.md §9: the web
 * says which app may open which of its addresses, in /.well-known/apple-app-site-association
 * and /.well-known/assetlinks.json. The mobile app claims the same paths.
 */

/** Addresses the app opens: the QR upload link, invites and portfolios. */
export const APP_LINK_PATHS = ['/m/yukle/*', '/davet/*', '/@*'] as const;

/** `TEAMID.bundle.id`: a 10-character Apple team ID, then the bundle identifier. */
const iosAppId = z.string().regex(/^[A-Z0-9]{10}\.[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/);
/** A Java-style package name, at least two parts. */
const androidPackage = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/);
/** SHA-256 of the signing certificate, as keytool prints it: 32 hex pairs with colons. */
const certFingerprint = z.string().regex(/^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/);

/** A comma-separated list; blanks and stray spaces are ignored. */
const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export interface AppLinkConfig {
  /** Empty when no iOS app is configured. */
  iosAppIds: string[];
  /** Null when no Android app is configured. */
  android: { packageName: string; fingerprints: string[] } | null;
}

/**
 * Reads IOS_APP_IDS, ANDROID_APP_PACKAGE and ANDROID_CERT_FINGERPRINTS. A value in the wrong
 * shape throws, rather than publishing a file that would tie the site to the wrong app.
 */
export function parseAppLinkEnv(env: Record<string, string | undefined>): AppLinkConfig {
  const iosAppIds = z.array(iosAppId).parse(list(env.IOS_APP_IDS));
  const packageName = env.ANDROID_APP_PACKAGE?.trim() ?? '';
  const fingerprints = list(env.ANDROID_CERT_FINGERPRINTS).map((value) => value.toUpperCase());
  if (!packageName && fingerprints.length === 0) return { iosAppIds, android: null };
  if (!packageName || fingerprints.length === 0) {
    throw new Error('ANDROID_APP_PACKAGE and ANDROID_CERT_FINGERPRINTS are set together');
  }
  return {
    iosAppIds,
    android: {
      packageName: androidPackage.parse(packageName),
      fingerprints: z.array(certFingerprint).parse(fingerprints),
    },
  };
}

/**
 * The apple-app-site-association file: the paths the apps open (`components`, iOS 13+),
 * and `webcredentials`, so the app's sign-in can offer the passwords saved for the site.
 */
export function appleAppSiteAssociation(appIds: string[]) {
  return {
    applinks: {
      details: [
        {
          appIDs: appIds,
          components: APP_LINK_PATHS.map((path) => ({ '/': path })),
        },
      ],
    },
    webcredentials: { apps: appIds },
  };
}

/**
 * The assetlinks.json statement: the app opens the site's links and shares its saved
 * sign-ins. Android checks the paths in the app's own manifest, not here.
 */
export function assetLinks(android: { packageName: string; fingerprints: string[] }) {
  return [
    {
      relation: [
        'delegate_permission/common.handle_all_urls',
        'delegate_permission/common.get_login_creds',
      ],
      target: {
        namespace: 'android_app',
        package_name: android.packageName,
        sha256_cert_fingerprints: android.fingerprints,
      },
    },
  ];
}
