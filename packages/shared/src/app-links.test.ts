import { describe, expect, it } from 'vitest';

import { appleAppSiteAssociation, APP_LINK_PATHS, assetLinks, parseAppLinkEnv } from './app-links';

const PRINT = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join(':');

describe('parseAppLinkEnv', () => {
  it('reads nothing as no apps', () => {
    expect(parseAppLinkEnv({})).toEqual({ iosAppIds: [], android: null });
    expect(parseAppLinkEnv({ IOS_APP_IDS: ' , ', ANDROID_APP_PACKAGE: ' ' })).toEqual({
      iosAppIds: [],
      android: null,
    });
  });

  it('reads lists, trimmed, with fingerprints in upper case', () => {
    expect(
      parseAppLinkEnv({
        IOS_APP_IDS: 'ABCDE12345.app.tuval, ABCDE12345.app.tuval.dev',
        ANDROID_APP_PACKAGE: 'app.tuval',
        ANDROID_CERT_FINGERPRINTS: `${PRINT}, ${PRINT.replaceAll('00', 'ff')}`,
      }),
    ).toEqual({
      iosAppIds: ['ABCDE12345.app.tuval', 'ABCDE12345.app.tuval.dev'],
      android: {
        packageName: 'app.tuval',
        fingerprints: [PRINT.toUpperCase(), PRINT.replaceAll('00', 'ff').toUpperCase()],
      },
    });
  });

  it('refuses values in the wrong shape', () => {
    expect(() => parseAppLinkEnv({ IOS_APP_IDS: 'app.tuval' })).toThrow();
    expect(() => parseAppLinkEnv({ IOS_APP_IDS: 'abcde12345.app.tuval' })).toThrow();
    expect(() =>
      parseAppLinkEnv({ ANDROID_APP_PACKAGE: 'tuval', ANDROID_CERT_FINGERPRINTS: PRINT }),
    ).toThrow();
    expect(() =>
      parseAppLinkEnv({ ANDROID_APP_PACKAGE: 'app.tuval', ANDROID_CERT_FINGERPRINTS: 'AB:CD' }),
    ).toThrow();
  });

  it('wants the Android package and its fingerprints together', () => {
    expect(() => parseAppLinkEnv({ ANDROID_APP_PACKAGE: 'app.tuval' })).toThrow(/together/);
    expect(() => parseAppLinkEnv({ ANDROID_CERT_FINGERPRINTS: PRINT })).toThrow(/together/);
  });
});

describe('the files', () => {
  it('lists the app paths and shares sign-ins on iOS', () => {
    expect(appleAppSiteAssociation(['ABCDE12345.app.tuval'])).toEqual({
      applinks: {
        details: [
          {
            appIDs: ['ABCDE12345.app.tuval'],
            components: [{ '/': '/m/yukle/*' }, { '/': '/davet/*' }, { '/': '/@*' }],
          },
        ],
      },
      webcredentials: { apps: ['ABCDE12345.app.tuval'] },
    });
    expect(APP_LINK_PATHS).toContain('/m/yukle/*');
  });

  it('states both relations for the Android app', () => {
    expect(assetLinks({ packageName: 'app.tuval', fingerprints: [PRINT] })).toEqual([
      {
        relation: [
          'delegate_permission/common.handle_all_urls',
          'delegate_permission/common.get_login_creds',
        ],
        target: {
          namespace: 'android_app',
          package_name: 'app.tuval',
          sha256_cert_fingerprints: [PRINT],
        },
      },
    ]);
  });
});
