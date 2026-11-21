import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';
import { openDialog, phoneFor } from './phone';

// The "Eser ekle" dialog (ROADMAP 7.2, ARCHITECTURE.md §8.2). The test plays the phone: it
// claims the code with the same account and uploads a work for the session through the
// API, the way the app will; the dialog follows along by polling.

test('the dialog shows a code, follows the phone and ends with the work ready', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const { username } = await createAccount(page, request, `Ece ${uniqueSurname('Al')}`, 'addart');

  // The owner's own portfolio: the fixed buttons and the empty wall's one action.
  await expect(page).toHaveURL(`/@${username}`);
  const own = page.getByRole('group', { name: 'Sayfanın sahibi olarak' });
  await expect(own.getByRole('link', { name: 'Sayfayı düzenle' })).toHaveAttribute(
    'href',
    '/panel/portfolyo',
  );
  await expect(page.getByText('Henüz eser yok. İlk eserini telefonundan ekle.')).toBeVisible();

  await page.goto('/panel/eserler');
  const session = await openDialog(
    page,
    page.getByRole('main').getByRole('button', { name: 'Eser ekle' }),
  );
  expect(session.qrUrl).toMatch(/\/m\/yukle\/[A-Za-z0-9_-]{43}$/);

  const dialog = page.getByRole('dialog', { name: 'Eser ekle' });
  await expect(dialog.getByRole('img', { name: 'Telefonla okutulacak QR kod' })).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveText([
    /uygulamasını aç$/,
    /kamerasıyla kodu okut$/,
    /Eserini çek, bilgilerini gir$/,
  ]);
  await expect(dialog.getByRole('timer')).toHaveText(/^Kodun süresi (9|10):\d\d sonra doluyor$/);
  await expect(dialog.getByRole('status')).toHaveText('Telefon bekleniyor');

  const accessibility = await new AxeBuilder({ page })
    .include('[data-slot=add-artwork-dialog]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(accessibility.violations.map((v) => v.id)).toEqual([]);

  // Narrowest width: the dialog never scrolls sideways.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // The phone, signed in to the same account, reads the code.
  const phone = phoneFor(page, session);
  expect((await phone.claim()).status()).toBe(200);
  await expect(dialog.getByRole('status')).toHaveText('Telefon bağlandı');
  await expect(dialog.getByRole('img')).toHaveCount(0);
  await expect(dialog.getByRole('timer')).toHaveCount(0);

  // It drafts a work for the session, puts the file and completes it.
  const ticket = await phone.draft('Kıyıda Sabah');
  await expect(dialog.getByRole('status')).toHaveText('1 eser işleniyor');
  await phone.upload(ticket);

  await expect(dialog.getByRole('status')).toHaveText('1 eser hazır', { timeout: 45_000 });
  await expect(dialog.getByRole('list', { name: 'Bu oturumda eklenen eserler' })).toHaveText(
    /Kıyıda Sabah\s*Hazır/,
  );
  await phone.complete([ticket.artwork.id]);

  // Behind the dialog the page has caught up: the work is in the list.
  await dialog.getByRole('button', { name: 'Kapat' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('main').getByText('Kıyıda Sabah')).toBeVisible();
  // A claimed session is not cancelled by closing the dialog.
  const after = await page.request.get(`/api/v1/upload-sessions/${session.id}`);
  expect(((await after.json()) as { status: string }).status).toBe('completed');
});

test('closing the dialog before a phone reads the code cancels it', async ({ page, request }) => {
  await createAccount(page, request, `Nil ${uniqueSurname('Er')}`, 'addcancel');
  await page.goto('/panel');
  const session = await openDialog(
    page,
    page.getByRole('banner').getByRole('button', { name: 'Eser ekle' }),
  );
  const dialog = page.getByRole('dialog', { name: 'Eser ekle' });
  await expect(dialog.getByRole('status')).toHaveText('Telefon bekleniyor');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await expect
    .poll(async () => {
      const res = await page.request.get(`/api/v1/upload-sessions/${session.id}`);
      return ((await res.json()) as { status: string }).status;
    })
    .toBe('cancelled');
  // The code no longer works.
  expect((await phoneFor(page, session).claim()).status()).toBe(410);
});

test('on a phone’s browser the dialog offers the app instead of a code', async ({
  page,
  request,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'emulates its own phone');
  await createAccount(page, request, `Su ${uniqueSurname('Ay')}`, 'addphone');
  const phone = await browser.newContext({
    ...devices['Pixel 7'],
    baseURL,
    locale: 'tr-TR',
    storageState: await page.context().storageState(),
  });
  try {
    const mobile = await phone.newPage();
    await mobile.goto('/panel');
    const session = await openDialog(
      mobile,
      mobile.getByRole('banner').getByRole('button', { name: 'Eser ekle' }),
    );
    const dialog = mobile.getByRole('dialog', { name: 'Eser ekle' });
    await expect(dialog.getByRole('link', { name: 'Uygulamada aç' })).toHaveAttribute(
      'href',
      session.qrUrl,
    );
    await expect(dialog.getByRole('img')).toHaveCount(0);
    await expect(dialog.getByRole('status')).toHaveText('Telefon bekleniyor');
  } finally {
    await phone.close();
  }
});
