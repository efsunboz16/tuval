import path from 'node:path';

import { devices, expect, test } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// The guided camera in the phone's browser (ROADMAP 12.2): the live view finds the work's
// corners, waits for a steady hand and takes the picture by itself; the corners go to the
// server as a suggestion for the digitizer. Chrome's fake camera plays a recorded view of
// the work (fixtures/work-camera.mjpeg: one 960 × 1280 frame, work.jpg's painting on an
// off-white sheet at 50,290–910,990 on a grained table, textured as a phone sees paper:
// sharpness ~2500, no glare).

const FAKE_CAMERA = path.join(import.meta.dirname, 'fixtures', 'work-camera.mjpeg');

test.use({
  ...devices['Pixel 7'],
  // The narrowest supported width (CLAUDE.md).
  viewport: { width: 360, height: 740 },
  // The full browser: the headless shell has no camera to fake (NotSupportedError).
  channel: 'chromium',
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${FAKE_CAMERA}`,
    ],
  },
});

// The device decides the viewport here, not the project: one run is enough.
const PHONE_ONLY = 'phone emulated in the mobile project only';

test('the live camera finds the work, shoots by itself and suggests the corners', async ({
  page,
  context,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', PHONE_ONLY);
  test.setTimeout(150_000);
  await context.grantPermissions(['camera']);
  await createAccount(page, request, `Deniz ${uniqueSurname('Su')}`, 'livecam');
  await page.goto('/panel/eser-ekle');

  // The frames are looked at off the main thread.
  const worker = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Fotoğraf çek' }).click();
  const camera = page.getByRole('dialog', { name: 'Kamera' });
  await expect(camera).toBeVisible();
  // Named by the bundler: frame-check… in dev, turbopack-worker-… in a production build.
  await worker;
  await expect(camera.locator('[data-slot=live-camera-video]')).toBeVisible();
  // The work's corners are drawn over the view.
  await expect(camera.locator('[data-slot=live-camera-quad]')).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: testInfo.outputPath('live-camera.png') });

  // Held still, the camera takes the picture itself and the label comes next.
  await expect(page.getByRole('heading', { level: 2, name: 'Bilgiler' })).toBeFocused({
    timeout: 20_000,
  });
  await expect(camera).toBeHidden();
  await expect(page.getByRole('img', { name: 'Seçtiğin fotoğraf' })).toBeVisible();

  const digitize = page.waitForRequest(
    (req) => req.method() === 'POST' && /\/api\/v1\/artworks\/[^/]+\/digitize$/.test(req.url()),
  );
  await page.getByLabel('Eser adı').fill('Kıyıda Akşam');
  await page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await page.getByRole('button', { name: 'Devam' }).click();
  const body = (await digitize).postDataJSON() as {
    suggestedCorners: [number, number][] | null;
  };
  // The sheet's corners in the photo's own pixels (960 × 1280, as the camera films it), not
  // the preview's. Found on a 480 px preview, they land within ~3 % of the width; the
  // server refines a suggestion, it does not take it as given.
  const sheet = [
    [50, 290],
    [910, 290],
    [910, 990],
    [50, 990],
  ];
  expect(body.suggestedCorners).toHaveLength(4);
  body.suggestedCorners?.forEach(([x, y], i) => {
    expect(Math.abs(x - (sheet[i]?.[0] ?? 0))).toBeLessThan(30);
    expect(Math.abs(y - (sheet[i]?.[1] ?? 0))).toBeLessThan(30);
  });
});

test('a camera the browser may not use falls back to the phone camera app', async ({
  page,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', PHONE_ONLY);
  test.setTimeout(120_000);
  await createAccount(page, request, `Ada ${uniqueSurname('Su')}`, 'livecamno');
  // No permission granted: the browser refuses getUserMedia.
  await page.goto('/panel/eser-ekle');
  await page.getByRole('button', { name: 'Fotoğraf çek' }).click();
  const camera = page.getByRole('dialog', { name: 'Kamera' });
  await expect(camera.getByRole('alert')).toHaveText(/^Kamera izni verilmedi/, {
    timeout: 10_000,
  });

  const chooser = page.waitForEvent('filechooser');
  await camera.getByRole('button', { name: /telefonun kamerası/i }).click();
  await chooser;
  await expect(camera).toBeHidden();
});
