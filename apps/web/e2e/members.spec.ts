import { expect, test, type Browser, type APIRequestContext, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// Joining by request and running a club's members (ROADMAP 6.4). A club waiting for
// approval (CLUB_REQUIRES_APPROVAL, on in local development) is seen by its members
// only, so these need clubs that go live at once, as in CI.

/** Makes a club through the API as the signed-in page; returns its slug and status. */
async function makeClub(page: Page, name: string, joinPolicy: 'open' | 'request') {
  const res = await page.request.post('/api/v1/clubs', {
    headers: { origin: new URL(page.url()).origin },
    data: {
      name,
      schoolName: 'Işıklar Anadolu Lisesi',
      schoolType: 'lise',
      city: 'Eskişehir',
      joinPolicy,
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { slug: string; status: string };
}

/** A second person in a browser of their own. */
async function someoneElse(browser: Browser, request: APIRequestContext, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await createAccount(page, request, name, 'member-guest');
  return { context, page };
}

test('someone asks to join, is let in, given a role, banned, and let back', async ({
  page,
  browser,
  request,
}) => {
  test.slow();
  await createAccount(page, request, `Yönetici ${uniqueSurname('Su')}`, 'member-owner');
  const club = await makeClub(page, `Desen Kulübü ${uniqueSurname('Atolye')}`, 'request');
  test.skip(club.status === 'pending', 'new clubs wait for approval in this environment');
  const clubUrl = `/kulupler/${club.slug}`;

  const guestName = `Ece ${uniqueSurname('Tan')}`;
  const guest = await someoneElse(browser, request, guestName);
  const other = guest.page;

  // Asking, with a note.
  await other.goto(clubUrl);
  await other.getByRole('button', { name: 'Katılma isteği gönder' }).click();
  await other
    .getByLabel('Yöneticilere notun (isteğe bağlı)')
    .fill('Cuma atölyesine gelmek istiyorum.');
  await other.getByRole('button', { name: 'İsteği gönder' }).click();
  await expect(other.getByText('İsteğin onay bekliyor.')).toBeVisible();

  // The owner sees it counted in the menu, and lets them in.
  await page.goto(`${clubUrl}/yonetim/ayarlar`);
  await expect(page.getByRole('link', { name: /Üyeler.*1 bekleyen istek/ })).toBeVisible();
  await page.getByRole('link', { name: /^Üyeler/ }).click();
  await expect(page).toHaveURL(`${clubUrl}/yonetim/uyeler`);
  const requests = page.locator('[data-slot=join-requests]');
  await expect(requests.getByText('Cuma atölyesine gelmek istiyorum.')).toBeVisible();
  await requests.getByRole('button', { name: 'Onayla' }).click();
  await expect(page.getByText('Bekleyen katılma isteği yok.')).toBeVisible();
  const members = page.locator('[data-slot=manage-members]');
  await expect(members.getByRole('link', { name: guestName })).toBeVisible();

  await other.reload();
  await expect(other.getByText('Bu kulüpte: Üye')).toBeVisible();

  // A new role.
  const roleSelect = members.getByLabel(`${guestName} için rol`);
  await roleSelect.selectOption('editor');
  await expect(members.getByLabel(`${guestName} için rol`)).toHaveValue('editor');
  await other.reload();
  await expect(other.getByText('Bu kulüpte: Editör')).toBeVisible();

  // Banned: out, and kept out.
  const row = members.getByRole('group', { name: guestName });
  await row.getByRole('button', { name: 'Engelle' }).click();
  await expect(row.getByText(/engellensin mi\?/)).toBeVisible();
  await row.getByRole('button', { name: 'Engelle' }).click();
  const banned = page.locator('[data-slot=banned-members]');
  await expect(banned.getByRole('link', { name: guestName })).toBeVisible();
  await expect(members.getByRole('link', { name: guestName })).toHaveCount(0);

  await other.reload();
  await expect(other.getByText(/Bu kulüpte:/)).toHaveCount(0);
  await other.getByRole('button', { name: 'Katılma isteği gönder' }).click();
  await other.getByRole('button', { name: 'İsteği gönder' }).click();
  await expect(other.getByText('Bu kulübe katılamazsın.')).toBeVisible();

  // The ban lifted, they may ask again, and take it back.
  await banned.getByRole('button', { name: `${guestName} için engeli kaldır` }).click();
  await expect(page.getByText('Engellenen kimse yok.')).toBeVisible();
  await other.reload();
  await other.getByRole('button', { name: 'Katılma isteği gönder' }).click();
  await other.getByRole('button', { name: 'İsteği gönder' }).click();
  await expect(other.getByText('İsteğin onay bekliyor.')).toBeVisible();
  await other.getByRole('button', { name: 'İsteği geri çek' }).click();
  await expect(other.getByRole('button', { name: 'Katılma isteği gönder' })).toBeVisible();
  await guest.context.close();
});

test('an open club is joined with one press and left again', async ({ page, browser, request }) => {
  await createAccount(page, request, `Kurucu ${uniqueSurname('Can')}`, 'member-open');
  const club = await makeClub(page, `Açık Atölye ${uniqueSurname('Kulup')}`, 'open');
  test.skip(club.status === 'pending', 'new clubs wait for approval in this environment');
  const clubUrl = `/kulupler/${club.slug}`;

  // A visitor is asked to sign in first.
  const visitor = await browser.newContext();
  const anonymous = await visitor.newPage();
  await anonymous.goto(clubUrl);
  await expect(anonymous.getByRole('link', { name: 'Katılmak için giriş yap' })).toHaveAttribute(
    'href',
    `/giris?sonra=${encodeURIComponent(clubUrl)}`,
  );
  await visitor.close();

  const guest = await someoneElse(browser, request, `Deniz ${uniqueSurname('Ak')}`);
  const other = guest.page;
  await other.goto(clubUrl);
  await other.getByRole('button', { name: 'Kulübe katıl' }).click();
  await expect(other.getByText('Bu kulüpte: Üye')).toBeVisible();
  await expect(other.getByText('2 üye')).toBeVisible();

  await other.getByRole('button', { name: 'Kulüpten ayrıl' }).click();
  await other
    .getByRole('group', { name: 'Kulüpten ayrıl' })
    .getByRole('button', { name: 'Kulüpten ayrıl' })
    .click();
  await expect(other.getByRole('button', { name: 'Kulübe katıl' })).toBeVisible();
  await expect(other.getByText(/Bu kulüpte:/)).toHaveCount(0);
  await guest.context.close();

  // The owner has no way out but handing the club over.
  await page.goto(clubUrl);
  await expect(page.getByRole('button', { name: 'Kulüpten ayrıl' })).toHaveCount(0);
});
