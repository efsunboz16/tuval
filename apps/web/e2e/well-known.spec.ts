import { expect, test } from '@playwright/test';

// /.well-known (ROADMAP 7.4): the files that let the app open the site's links. The web
// server runs with this process's environment, so the test knows what it was given; CI
// passes made-up identities (ci.yml), a bare local run none.

const ios = (process.env.IOS_APP_IDS ?? '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);
const androidPackage = process.env.ANDROID_APP_PACKAGE?.trim() ?? '';

test('apple-app-site-association names the app and its paths, or is not there', async ({
  request,
}) => {
  const res = await request.get('/.well-known/apple-app-site-association', { maxRedirects: 0 });
  if (ios.length === 0) {
    expect(res.status()).toBe(404);
    return;
  }
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/json');
  expect(await res.json()).toEqual({
    applinks: {
      details: [
        {
          appIDs: ios,
          components: [{ '/': '/m/yukle/*' }, { '/': '/davet/*' }, { '/': '/@*' }],
        },
      ],
    },
    webcredentials: { apps: ios },
  });
});

test('assetlinks.json names the Android app and its certificate, or is not there', async ({
  request,
}) => {
  const res = await request.get('/.well-known/assetlinks.json', { maxRedirects: 0 });
  if (!androidPackage) {
    expect(res.status()).toBe(404);
    return;
  }
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/json');
  const [statement] = (await res.json()) as {
    relation: string[];
    target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
  }[];
  expect(statement?.relation).toContain('delegate_permission/common.handle_all_urls');
  expect(statement?.target).toMatchObject({
    namespace: 'android_app',
    package_name: androidPackage,
  });
  expect(statement?.target.sha256_cert_fingerprints[0]).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/);
});
