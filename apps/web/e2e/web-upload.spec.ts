import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// Adding a work from the browser (ROADMAP 12.1): "Eser ekle" offers this device first;
// the photo goes up as a raw draft, the server digitizes it, the artist accepts the result
// and the work hangs in the portfolio. Without the server the photo can go as it is.

const WORK = path.join(import.meta.dirname, 'fixtures', 'work.jpg');

const A11Y_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectAccessible(page: Page) {
  const result = await new AxeBuilder({ page }).include('main').withTags(A11Y_TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
}

/** From the panel's "Eser ekle" to the review, with `title` on the label. */
async function startUpload(page: Page, title: string) {
  let sessions = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/v1/upload-sessions')) sessions++;
  });

  await page.goto('/panel/eserler');
  await page.getByRole('main').getByRole('button', { name: 'Eser ekle' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eser ekle' });
  await dialog.getByRole('link', { name: /^Bu cihazdan ekle/ }).click();
  await expect(page).toHaveURL('/panel/eser-ekle');
  await expect(dialog).toBeHidden();
  // Choosing this device opens no code for the app.
  expect(sessions).toBe(0);

  await expect(page.getByRole('heading', { level: 1, name: 'Eser ekle' })).toBeVisible();
  await expectAccessible(page);
  await page.locator('[data-slot=photo-file]').setInputFiles(WORK);

  await expect(page.getByRole('heading', { level: 2, name: 'Bilgiler' })).toBeFocused();
  await expect(page.getByRole('img', { name: 'Seçtiğin fotoğraf' })).toBeVisible();
  // The shared rules (checkDraft): a title and a medium are needed.
  await page.getByRole('button', { name: 'Devam' }).click();
  await expect(page.getByText('Eser adı 1 ile 120 karakter arasında olmalı.')).toBeVisible();
  await expect(page.getByText('Eserin tekniğini seç.')).toBeVisible();
  await expect(page.getByLabel('Eser adı')).toBeFocused();
  await expectAccessible(page);

  await page.getByLabel('Eser adı').fill(title);
  await page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await page.getByLabel('Yükseklik').fill('30');
  await page.getByLabel('Genişlik').fill('40');
  await page.getByRole('button', { name: 'Devam' }).click();
}

test('a work added in the browser is digitized on the server and hangs in the portfolio', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const { username } = await createAccount(
    page,
    request,
    `Selin ${uniqueSurname('Ay')}`,
    'webupload',
  );
  await startUpload(page, 'Liman Işıkları');

  const accept = page.getByRole('button', { name: 'Bu hâliyle ekle' });
  const unavailable = page.getByText('Şu an sunucuda düzeltme yapılamıyor');
  await expect(accept.or(unavailable)).toBeVisible({ timeout: 100_000 });
  test.skip(await unavailable.isVisible(), 'no digitizer here; the next test covers this case');

  await expect(
    page.getByRole('img', { name: '“Liman Işıkları”, sunucunun düzelttiği hâliyle' }),
  ).toBeVisible();
  await expect(page.locator('[data-slot=digitize-verdict]')).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({
    path: test.info().outputPath(`server-review-${test.info().project.name}.png`),
  });
  // The result fits the narrowest width: the page never scrolls sideways.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // A quarter turn each way and back: the result turns in place, never cropped.
  const shown = page.locator('[data-slot=digitize-turned]').first();
  await page.getByRole('button', { name: 'Sağa döndür' }).click();
  await expect(shown).toHaveCSS('transform', /matrix\(0, 1, -1, 0/);
  await page.getByRole('button', { name: 'Sola döndür' }).click();
  await expect(shown).toHaveCSS('transform', /matrix\(1, 0, 0, 1/);

  // Corners moved by keys: a new run on the server, which takes them as they are.
  const firstImage = await page.locator('[data-slot=digitize-after]').getAttribute('src');
  await page.getByRole('button', { name: 'Köşeleri ayarla' }).click();
  await expect(page.getByRole('button', { name: 'Sol üst köşe' })).toBeFocused();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const sent = page.waitForRequest(
    (req) => req.method() === 'POST' && req.url().endsWith('/digitize'),
  );
  const finished = page.waitForResponse(async (res) => {
    if (res.request().method() !== 'GET' || !res.url().endsWith('/digitization')) return false;
    const state = (await res.json()) as { run: number; state: string };
    return state.run === 2 && state.state === 'done';
  });
  await page.getByRole('button', { name: 'Köşelerle yeniden düzelt' }).click();
  const asked = (await sent).postDataJSON() as { corners: number[][] };
  const run = (await (await finished).json()) as { result: { corners: number[][] } };
  expect(run.result.corners).toEqual(asked.corners);
  await expect(accept).toBeVisible({ timeout: 100_000 });
  await expect(page.locator('[data-slot=digitize-after]')).not.toHaveAttribute('src', firstImage!);

  // Leaving the review deletes the raw draft; going on makes a new one.
  const left = page.waitForRequest(
    (req) => req.method() === 'DELETE' && /\/api\/v1\/artworks\/[^/]+$/.test(req.url()),
  );
  await page.getByRole('button', { name: 'Bilgilere dön' }).click();
  await left;
  await expect(page.getByLabel('Eser adı')).toHaveValue('Liman Işıkları');
  await page.getByRole('button', { name: 'Devam' }).click();
  await expect(accept).toBeVisible({ timeout: 100_000 });

  await accept.click();
  await expect(page.getByRole('heading', { level: 2, name: 'Eser eklendi' })).toBeVisible();
  await expect(page.getByText('“Liman Işıkları” portfolyonda.')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('link', { name: 'Portfolyona git' }).click();
  await expect(page).toHaveURL(`/@${username}`);
  await expect(
    page.getByRole('main').getByRole('link', { name: /^Liman Işıkları, / }),
  ).toBeVisible();
});

test('without the server the photo goes as it is, and the raw draft is deleted', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await createAccount(page, request, `Bora ${uniqueSurname('Er')}`, 'webasis');
  // The server says it cannot digitize, as when no digitizer is set up.
  await page.route('**/api/v1/artworks/*/digitize', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'DIGITIZER_UNAVAILABLE', message: 'unavailable', details: {} },
      }),
    }),
  );
  await startUpload(page, 'Sisli Sabah');

  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    /Şu an sunucuda düzeltme yapılamıyor/,
  );
  const deleted = page.waitForRequest(
    (req) => req.method() === 'DELETE' && /\/api\/v1\/artworks\/[^/]+$/.test(req.url()),
  );
  await page.getByRole('button', { name: 'Fotoğrafı olduğu gibi ekle' }).click();
  await deleted;

  await expect(page.getByText('“Sisli Sabah” portfolyonda.')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('main').getByRole('link', { name: 'Eserlerim' }).click();
  await expect(page).toHaveURL('/panel/eserler');
  // One work: the raw draft did not stay behind.
  await expect(page.getByRole('main').getByText('Sisli Sabah')).toHaveCount(1);
});

type Corners = [number, number][];

/**
 * The review (ROADMAP 12.3) against a stand-in digitizer, so it runs where there is none
 * (CI): every run is answered at once, the found corners with a margin pair, and a run
 * with the person's corners returns those corners and a new image.
 */
test('the review compares, moves the corners by mouse, touch and keys, and a new run changes the result', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120_000);
  await createAccount(page, request, `Ece ${uniqueSurname('Su')}`, 'webreview');

  let frame = { width: 0, height: 0 };
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/v1/artworks/drafts')) {
      const body = req.postDataJSON() as { file: { width: number; height: number } };
      frame = { width: body.file.width, height: body.file.height };
    }
  });

  const runs: { corners: Corners | null; enhance: boolean }[] = [];
  const found = (): Corners => {
    const { width: w, height: h } = frame;
    return [
      [0.15 * w, 0.15 * h],
      [0.85 * w, 0.17 * h],
      [0.83 * w, 0.85 * h],
      [0.17 * w, 0.83 * h],
    ].map(([x, y]) => [Math.round(x!), Math.round(y!)]);
  };
  const margin = (): Corners => {
    const { width: w, height: h } = frame;
    return [
      [0.05 * w, 0.05 * h],
      [0.95 * w, 0.05 * h],
      [0.95 * w, 0.95 * h],
      [0.05 * w, 0.95 * h],
    ].map(([x, y]) => [Math.round(x!), Math.round(y!)]);
  };
  await page.route('**/api/v1/artworks/*/digitize', async (route) => {
    const body = route.request().postDataJSON() as { corners: Corners | null; enhance: boolean };
    runs.push(body);
    const run = runs.length;
    const own = body.corners === null;
    const artworkId = route.request().url().split('/').at(-2);
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({
        artworkId,
        run,
        state: 'done',
        enhance: body.enhance,
        result: {
          corners: body.corners ?? found(),
          alternateCorners: own ? margin() : null,
          cornerConfidence: 0.9,
          aspectSource: 'quad',
          calibrationCard: null,
          // A run with the person's corners has another shape.
          width: own ? 1200 : 900,
          height: own ? 900 : 1200,
          quality: {
            score: own ? 52 : 81,
            verdict: own ? 'retake' : 'good',
            issues: own ? [{ code: 'GLARE', region: null }] : [],
          },
          pipelineVersion: 'e2e',
        },
        imageUrl: `http://localhost:3000/__e2e/result-${run}.jpg`,
      }),
    });
  });
  await page.route('**/__e2e/result-*.jpg', (route) =>
    route.fulfill({ status: 200, contentType: 'image/jpeg', path: WORK }),
  );

  await startUpload(page, 'Kıyıda Akşam');
  const accept = page.getByRole('button', { name: 'Bu hâliyle ekle' });
  await expect(accept).toBeVisible({ timeout: 60_000 });
  const after = page.locator('[data-slot=digitize-after]');
  await expect(after).toHaveAttribute('src', /result-1\.jpg$/);
  await expect(page.getByText('Yeniden çekmeyi düşün.')).toBeVisible();
  await expectAccessible(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({
    path: testInfo.outputPath(`review-${testInfo.project.name}.png`),
    fullPage: true,
  });

  // Before and after: the line moves with the keys and the pointer.
  const slider = page.getByRole('slider', { name: 'Önce ve sonra' });
  const before = page.locator('[data-slot=digitize-before]');
  await expect(slider).toHaveAttribute('aria-valuenow', '50');
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuenow', '40');
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuenow', '100');
  await expect(before).toHaveCSS('clip-path', 'inset(0px 0% 0px 0px)');
  const compare = (await page.locator('[data-slot=before-after]').boundingBox())!;
  await page.mouse.click(compare.x + compare.width * 0.25, compare.y + compare.height / 2);
  await expect(slider).toHaveAttribute('aria-valuenow', /^2[4-6]$/);

  // A quarter turn turns both pictures in place.
  const turned = page.locator('[data-slot=digitize-turned]');
  await page.getByRole('button', { name: 'Sağa döndür' }).click();
  await expect(turned.first()).toHaveCSS('transform', /matrix\(0, 1, -1, 0/);
  await page.getByRole('button', { name: 'Sola döndür' }).click();
  await expect(turned.first()).toHaveCSS('transform', /matrix\(1, 0, 0, 1/);

  // "Otomatik iyileştirme" off: a run with corners and perspective only.
  await page.getByRole('switch', { name: 'Otomatik iyileştirme' }).click();
  await expect(after).toHaveAttribute('src', /result-2\.jpg$/);
  expect(runs[1]).toMatchObject({ corners: null, enhance: false });
  await page.getByRole('switch', { name: 'Otomatik iyileştirme' }).click();
  await expect(after).toHaveAttribute('src', /result-3\.jpg$/);

  // The blank margin: a run with the wider corners the server offered.
  await page.getByRole('switch', { name: 'Kenar boşluğunu dahil et' }).click();
  await expect(after).toHaveAttribute('src', /result-4\.jpg$/);
  expect(runs[3]).toEqual({ corners: margin(), enhance: true, suggestedCorners: null });
  await page.getByRole('switch', { name: 'Kenar boşluğunu dahil et' }).click();
  await expect(after).toHaveAttribute('src', /result-5\.jpg$/);
  expect(runs[4]!.corners).toEqual(found());

  // The corners: one dragged (mouse on a computer, a finger on a phone), one moved by keys.
  await page.getByRole('button', { name: 'Köşeleri ayarla' }).click();
  await expect(page.locator('[data-slot=corner-editor]')).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({
    path: testInfo.outputPath(`corners-${testInfo.project.name}.png`),
    fullPage: true,
  });
  const photo = (await page.getByRole('img', { name: /köşe tutamaçlarıyla$/ }).boundingBox())!;
  const scale = photo.width / frame.width;

  const topLeft = page.getByRole('button', { name: 'Sol üst köşe' });
  // Opened, the first corner has the focus; "Vazgeç" gives it back to the button.
  await expect(topLeft).toBeFocused();
  await page.getByRole('button', { name: 'Vazgeç' }).click();
  const adjust = page.getByRole('button', { name: 'Köşeleri ayarla' });
  await expect(adjust).toBeFocused();
  await adjust.click();
  await expect(topLeft).toBeFocused();
  const grip = (await topLeft.boundingBox())!;
  const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
  const by = { x: 40, y: 30 };
  if (testInfo.project.name === 'mobile') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: from.x, y: from.y }],
    });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: from.x + (by.x * i) / 8, y: from.y + (by.y * i) / 8 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
    await page.mouse.up();
  }

  const bottomRight = page.getByRole('button', { name: 'Sağ alt köşe' });
  await bottomRight.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowUp');

  await page.getByRole('button', { name: 'Köşelerle yeniden düzelt' }).click();
  await expect(after).toHaveAttribute('src', /result-6\.jpg$/);
  const sent = runs[5]!.corners!;
  const start = found();
  // Dragged: the corner went as far as the pointer did, in the photo's pixels.
  expect(Math.abs(sent[0]![0] - (start[0]![0] + by.x / scale))).toBeLessThanOrEqual(2 / scale);
  expect(Math.abs(sent[0]![1] - (start[0]![1] + by.y / scale))).toBeLessThanOrEqual(2 / scale);
  // Keys: two large steps left, one small step up.
  expect(Math.abs(sent[2]![0] - (start[2]![0] - 40 / scale))).toBeLessThanOrEqual(1);
  expect(Math.abs(sent[2]![1] - (start[2]![1] - 2 / scale))).toBeLessThanOrEqual(1);
  expect([sent[1], sent[3]]).toEqual([start[1], start[3]]);
  // The new run changed the result: its shape and its verdict.
  const shape = (await page.locator('[data-slot=before-after]').boundingBox())!;
  expect(shape.height).toBeGreaterThan(shape.width);
  await expect(page.getByText('İyi görünüyor.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yeniden çek' })).toBeHidden();

  // "Sıfırla" in the editor goes back to the server's own corners.
  await page.getByRole('button', { name: 'Köşeleri ayarla' }).click();
  await page.getByRole('button', { name: 'Sıfırla' }).click();
  await page.getByRole('button', { name: 'Köşelerle yeniden düzelt' }).click();
  await expect(after).toHaveAttribute('src', /result-7\.jpg$/);
  expect(runs[6]!.corners).toEqual(found());
});

test('a retake keeps the label and shows what the server noticed', async ({ page, request }) => {
  test.setTimeout(120_000);
  await createAccount(page, request, `Arda ${uniqueSurname('Gök')}`, 'webretake');
  await page.route('**/api/v1/artworks/*/digitize', (route) =>
    route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({
        artworkId: route.request().url().split('/').at(-2),
        run: 1,
        state: 'done',
        enhance: true,
        result: {
          corners: [
            [60, 60],
            [740, 60],
            [740, 540],
            [60, 540],
          ],
          alternateCorners: null,
          cornerConfidence: 0.4,
          aspectSource: 'quad',
          calibrationCard: null,
          width: 1200,
          height: 900,
          quality: {
            score: 40,
            verdict: 'retake',
            issues: [
              { code: 'GLARE', region: null },
              { code: 'BLUR', region: null },
            ],
          },
          pipelineVersion: 'e2e',
        },
        imageUrl: 'http://localhost:3000/__e2e/result-1.jpg',
      }),
    }),
  );
  await page.route('**/__e2e/result-*.jpg', (route) =>
    route.fulfill({ status: 200, contentType: 'image/jpeg', path: WORK }),
  );

  await startUpload(page, 'Rüzgârlı Tepe');
  const retake = page.getByRole('button', { name: 'Yeniden çek' });
  await expect(retake).toBeVisible({ timeout: 60_000 });
  const deleted = page.waitForRequest(
    (req) => req.method() === 'DELETE' && /\/api\/v1\/artworks\/[^/]+$/.test(req.url()),
  );
  await retake.click();
  await deleted;

  await expect(page.getByRole('heading', { level: 2, name: 'Fotoğraf' })).toBeFocused();
  const note = page.locator('[data-slot=retake-note]');
  await expect(note.getByRole('heading', { name: 'Son fotoğrafta:' })).toBeVisible();
  await expect(note.getByText(/^Parlama var\./)).toBeVisible();
  await expect(note.getByText(/^Görüntü biraz bulanık\./)).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({
    path: test.info().outputPath(`retake-${test.info().project.name}.png`),
    fullPage: true,
  });

  // The label stays as it was typed.
  await page.locator('[data-slot=photo-file]').setInputFiles(WORK);
  await expect(page.getByLabel('Eser adı')).toHaveValue('Rüzgârlı Tepe');
  await expect(page.getByLabel('Yükseklik')).toHaveValue('30');
});
