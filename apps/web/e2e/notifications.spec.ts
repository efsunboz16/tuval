import { expect, test } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// In-app notifications (ROADMAP 6.8): someone joins through an admin's invite link; the
// admin's bell shows it, the notifications page lists it, and opening the page clears the
// count.

test('a join through an invite reaches the bell and the notifications page', async ({
  page,
  browser,
  request,
}) => {
  test.slow();
  await createAccount(page, request, `Kurucu ${uniqueSurname('Can')}`, 'notify-owner');
  const origin = new URL(page.url()).origin;
  const clubName = `Baskı Kulübü ${uniqueSurname('Atolye')}`;
  const club = await page.request.post('/api/v1/clubs', {
    headers: { origin },
    data: {
      name: clubName,
      schoolName: 'Işıklar Anadolu Lisesi',
      schoolType: 'lise',
      city: 'Eskişehir',
      joinPolicy: 'invite_only',
    },
  });
  expect(club.status()).toBe(201);
  const { slug } = (await club.json()) as { slug: string };
  const invite = await page.request.post(`/api/v1/clubs/${slug}/invites`, {
    headers: { origin },
    data: { grantsRole: 'member' },
  });
  expect(invite.status()).toBe(201);
  const { token } = (await invite.json()) as { token: string };

  // Nothing yet.
  await page.goto('/panel');
  const bell = page.locator('[data-slot=notification-bell]');
  await expect(bell).toHaveAttribute('data-unread', '0');

  // Someone joins with the link.
  const context = await browser.newContext();
  const other = await context.newPage();
  const joinerName = `Davetli ${uniqueSurname('Ada')}`;
  await createAccount(other, request, joinerName, 'notify-guest');
  await other.goto(`/davet/${token}`);
  await other.getByRole('button', { name: 'Kulübe katıl' }).click();
  await expect(other.getByText('Bu kulüpte: Üye')).toBeVisible();
  await context.close();

  // The bell counts it; the page shows it highlighted, then the count clears.
  await page.goto('/panel');
  await expect(bell).toHaveAttribute('data-unread', '1');
  await expect(bell).toHaveAccessibleName('Bildirimler, 1 okunmamış');
  await bell.click();
  await expect(page).toHaveURL('/panel/bildirimler');
  const line = page.locator('[data-slot=notification]', { hasText: joinerName });
  await expect(line).toHaveAttribute('data-read', 'false');
  await expect(line).toContainText(`davet bağlantınla ${clubName} kulübüne katıldı.`);
  await expect(bell).toHaveAttribute('data-unread', '0');

  // Read from now on; the line leads to the club's members.
  await page.reload();
  await expect(line).toHaveAttribute('data-read', 'true');
  await line.getByRole('link').click();
  await expect(page).toHaveURL(`/kulupler/${slug}/yonetim/uyeler`);
});
