import { expect, test, type Browser, type APIRequestContext } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';
import { grantPlatformRole } from './platform-admin';

// The platform panel (ROADMAP 6.9): someone reports a person from their portfolio; a
// platform admin finds it in /admin, suspends the account (its portfolio leaves the
// site), answers the report, and the reporter is told. The suspension is lifted from the
// accounts list, and every step is in the audit log. Nobody else gets into /admin.

async function person(browser: Browser, request: APIRequestContext, name: string, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const account = await createAccount(page, request, name, prefix);
  return { context, page, ...account };
}

test('a report reaches the admins, who suspend the account and answer it', async ({
  page,
  browser,
  request,
}) => {
  test.slow();
  const artistName = `Ressam ${uniqueSurname('Kara')}`;
  const artist = await createAccount(page, request, artistName, 'report-target');

  // Someone reports the artist from their portfolio.
  const reporter = await person(browser, request, `Okur ${uniqueSurname('Ak')}`, 'reporter');
  await reporter.page.goto(`/@${artist.username}`);
  await reporter.page.getByRole('button', { name: 'Şikâyet et' }).click();
  const dialog = reporter.page.getByRole('dialog', { name: 'Bu kişiyi şikâyet et' });
  await dialog.getByRole('button', { name: 'Gönder' }).click();
  await expect(dialog.getByText('Bir neden seç.')).toBeVisible();
  await dialog.getByLabel('Spam ya da yanıltıcı').check();
  await dialog.getByLabel('Açıklama (isteğe bağlı)').fill('Her yere aynı bağlantıyı bırakıyor.');
  await dialog.getByRole('button', { name: 'Gönder' }).click();
  await expect(dialog.getByText('Teşekkürler. Şikâyetin alındı')).toBeVisible();
  await dialog.getByRole('button', { name: 'Kapat' }).first().click();

  // One's own portfolio has no such button.
  await page.goto(`/@${artist.username}`);
  await expect(page.locator('[data-slot=report]')).toHaveCount(0);
  // And the panel is not for ordinary accounts.
  expect((await page.goto('/admin'))?.status()).toBe(404);

  // A platform admin.
  const admin = await person(browser, request, `Yönetici ${uniqueSurname('Er')}`, 'admin');
  grantPlatformRole(admin.email, 'admin');
  await admin.page.goto('/panel');
  await admin.page.getByRole('button', { name: /hesap menüsü/ }).click();
  await admin.page.getByRole('menuitem', { name: 'Yönetim paneli' }).click();
  await expect(admin.page).toHaveURL('/admin');
  await expect(admin.page.getByRole('heading', { level: 1, name: 'Özet' })).toBeVisible();
  await admin.page.getByRole('link', { name: /Açık şikâyet/ }).click();
  await expect(admin.page).toHaveURL('/admin/sikayetler');

  const card = admin.page.locator('[data-slot=report]', { hasText: artistName });
  await expect(card).toContainText('Spam ya da yanıltıcı');
  await expect(card).toContainText('Her yere aynı bağlantıyı bırakıyor.');
  await card.getByRole('button', { name: 'Kişiyi askıya al' }).click();
  await card.getByRole('button', { name: 'Evet, askıya al' }).click();
  await expect(card.getByText('Sahibi askıda')).toBeVisible();

  // Suspended: the portfolio is gone for everyone else.
  const visitor = await browser.newContext();
  const outsider = await visitor.newPage();
  expect((await outsider.goto(`/@${artist.username}`))?.status()).toBe(404);

  await card.getByLabel(/Yanıt notu/).fill('Spam hesap.');
  await card.getByRole('button', { name: 'Çözüldü' }).click();
  await expect(card).toHaveCount(0);
  await admin.page.getByRole('link', { name: 'Çözüldü' }).click();
  await expect(admin.page.locator('[data-slot=report]', { hasText: artistName })).toContainText(
    'Spam hesap.',
  );

  // The reporter hears of it.
  await reporter.page.goto('/panel/bildirimler');
  await expect(
    reporter.page.locator('[data-slot=notification][data-type="report.resolved"]').first(),
  ).toContainText('Şikâyetin incelendi.');

  // Lifted from the accounts list; the portfolio is back.
  await admin.page.goto(`/admin/kullanicilar?q=${encodeURIComponent(artist.username)}`);
  const row = admin.page.locator('[data-slot=admin-user]', { hasText: artistName });
  await expect(row).toHaveAttribute('data-status', 'suspended');
  await row.getByRole('button', { name: 'Askıyı kaldır' }).click();
  await expect(row).toHaveAttribute('data-status', 'active');
  expect((await outsider.goto(`/@${artist.username}`))?.status()).toBe(200);

  // The audit log has both steps, by the admin.
  await admin.page.goto('/admin/kayitlar?tur=user');
  const lines = admin.page.locator('[data-slot=audit-log]', { hasText: artistName });
  await expect(lines.first()).toContainText('hesabın askısını kaldırdı');
  await expect(lines.nth(1)).toContainText('hesabı askıya aldı');

  await visitor.close();
  await reporter.context.close();
  await admin.context.close();
});
