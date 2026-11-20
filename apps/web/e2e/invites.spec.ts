import { expect, test, type Page } from '@playwright/test';

import { createAccount, PASSWORD, uniqueSurname } from './accounts';
import { linkFromEmail, uniqueEmail } from './mailpit';

// Invite links (ROADMAP 6.3, ARCHITECTURE.md §8.4): an admin makes one in the club's
// management; whoever opens it sees the club, signs up or in, comes back and joins with
// one deliberate press. A pending club (CLUB_REQUIRES_APPROVAL locally) takes invites too.

/** Makes a club through the API as the signed-in page; returns its slug. */
async function makeClub(page: Page, name: string): Promise<string> {
  const res = await page.request.post('/api/v1/clubs', {
    headers: { origin: new URL(page.url()).origin },
    data: { name, schoolName: 'Işıklar Anadolu Lisesi', schoolType: 'lise', city: 'Eskişehir' },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { slug: string }).slug;
}

/** Makes a link on the club's invites page; returns it. */
async function makeInvite(page: Page, slug: string, label: string, maxUses?: number) {
  await page.goto(`/kulupler/${slug}/yonetim/davetler`);
  await page.getByLabel('Etiket').fill(label);
  if (maxUses !== undefined) await page.getByLabel('Kullanım limiti').fill(String(maxUses));
  await page.getByRole('button', { name: 'Bağlantı oluştur' }).click();
  await expect(page.getByText('Bağlantı hazır; listenin başında.')).toBeVisible();
  const invite = page.getByRole('article', { name: label });
  const url = await invite.getByLabel('Davet bağlantısı').inputValue();
  expect(url).toMatch(/\/davet\/[0-9A-Za-z]{22}$/);
  return { invite, path: new URL(url).pathname };
}

test('someone new signs up through an invite link, comes back and joins', async ({
  page,
  browser,
  request,
}) => {
  test.slow();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await createAccount(page, request, `Davetçi ${uniqueSurname('Su')}`, 'invite-owner');
  const name = `Baskı Kulübü ${uniqueSurname('Atolye')}`;
  const slug = await makeClub(page, name);

  // The management page: make a one-use link, copy it, see its QR code.
  await page.goto(`/kulupler/${slug}/yonetim/ayarlar`);
  await page.getByRole('link', { name: 'Davetler' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Davet bağlantıları' })).toBeVisible();
  const { invite, path } = await makeInvite(page, slug, 'Güz dönemi', 1);
  await expect(invite.getByText('Etkin')).toBeVisible();
  await expect(invite.getByText('0 / 1')).toBeVisible();
  await invite.getByRole('button', { name: 'Kopyala' }).click();
  await expect(invite.getByText('Bağlantı kopyalandı.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(path);
  await invite.getByText('QR kodu').click();
  await expect(invite.getByRole('img', { name: 'Davet bağlantısının QR kodu' })).toBeVisible();

  // Someone without an account opens it.
  const guest = await browser.newContext();
  const other = await guest.newPage();
  const res = await other.goto(path);
  expect(res?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(other.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await expect(other.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(other.getByText('Bu bağlantıyla kulübe üye olarak katılabilirsin.')).toBeVisible();
  await expect(other.getByRole('link', { name: 'Katılmak için giriş yap' })).toHaveAttribute(
    'href',
    `/giris?sonra=${encodeURIComponent(path)}`,
  );

  // Sign up, verify, welcome: and back at the invite.
  await other.getByRole('link', { name: 'Hesabın yok mu? Kayıt ol' }).click();
  await expect(other).toHaveURL(`/kayit?sonra=${encodeURIComponent(path)}`);
  const email = uniqueEmail('invite-guest');
  await other.getByLabel('Ad soyad').fill(`Davetli ${uniqueSurname('Ada')}`);
  await other.getByLabel('E-posta').fill(email);
  await other.getByLabel('Şifre').fill(PASSWORD);
  await other.getByLabel('Kullanım şartlarını kabul ediyorum.').check();
  await other.getByLabel('KVKK aydınlatma metnini okudum.').check();
  await other.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(other).toHaveURL(/\/eposta-dogrula\?sonra=/);
  await other.goto(await linkFromEmail(request, email, 'E-posta adresini doğrula'));
  await other.getByRole('link', { name: 'Devam et' }).click();
  await expect(other).toHaveURL(/\/hosgeldin\?sonra=/);
  await other.getByRole('button', { name: 'Portfolyoma git' }).click();
  await expect(other).toHaveURL(path, { timeout: 15_000 });

  // Nothing happens until the button is pressed.
  await other.getByRole('button', { name: 'Kulübe katıl' }).click();
  await expect(other).toHaveURL(`/kulupler/${slug}`, { timeout: 15_000 });
  await expect(other.getByText('Bu kulüpte: Üye')).toBeVisible();
  await expect(other.getByText('2 üye')).toBeVisible();

  // Opened again, the link says they are in.
  await other.goto(path);
  await expect(other.getByText('Bu kulübün zaten üyesisin.')).toBeVisible();
  await guest.close();

  // Used up: the admin sees it, and the next person is told.
  await page.reload();
  await expect(invite.getByText('Limit doldu')).toBeVisible();
  await expect(invite.getByText('1 / 1')).toBeVisible();
  const visitor = await browser.newContext();
  const late = await visitor.newPage();
  await late.goto(path);
  await expect(late.getByText(/kullanım limitine ulaşmış/)).toBeVisible();
  await expect(late.getByRole('link', { name: 'Katılmak için giriş yap' })).toHaveCount(0);
  await visitor.close();
});

test('a revoked link stops working at once', async ({ page, browser, request }) => {
  await createAccount(page, request, `Davetçi ${uniqueSurname('Ece')}`, 'invite-revoker');
  const slug = await makeClub(page, `Çizgi Kulübü ${uniqueSurname('Atolye')}`);
  const { invite, path } = await makeInvite(page, slug, 'Bahar dönemi');

  await invite.getByRole('button', { name: 'İptal et' }).click();
  await expect(invite.getByText(/geri alınamaz/)).toBeVisible();
  await invite.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(invite.getByText('Etkin')).toBeVisible();
  await invite.getByRole('button', { name: 'İptal et' }).click();
  await invite
    .getByRole('group', { name: 'İptal et' })
    .getByRole('button', { name: 'İptal et' })
    .click();
  await expect(invite.getByText('İptal edildi')).toBeVisible();
  await expect(invite.getByLabel('Davet bağlantısı')).toHaveCount(0);

  const visitor = await browser.newContext();
  const other = await visitor.newPage();
  await other.goto(path);
  await expect(other.getByText('Bu davet bağlantısı iptal edilmiş.')).toBeVisible();
  await visitor.close();
});

test('a link that does not exist is not found', async ({ page }) => {
  for (const token of ['yok', 'A'.repeat(22)]) {
    const res = await page.goto(`/davet/${token}`);
    expect(res?.status()).toBe(404);
  }
});
