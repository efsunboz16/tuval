import { expect, test } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';
import { openDialog, phoneFor } from './phone';

// Phase 7 acceptance (ROADMAP 7.5): the web's "Eser ekle" dialog opens, a script acting as
// the phone claims the code and uploads two works, the dialog says "2 eser hazır" while it
// is still open, and the works hang on the portfolio, for visitors too.

test('the phone uploads two works and the web shows them ready, then on the wall', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(150_000);
  const { username } = await createAccount(page, request, `Ada ${uniqueSurname('Su')}`, 'phase7');

  // The dialog, from the owner's own empty portfolio.
  await expect(page).toHaveURL(`/@${username}`);
  const session = await openDialog(
    page,
    page.getByRole('group', { name: 'Sayfanın sahibi olarak' }).getByRole('button', {
      name: 'Eser ekle',
    }),
  );
  const dialog = page.getByRole('dialog', { name: 'Eser ekle' });
  const status = dialog.getByRole('status');
  await expect(dialog.getByRole('img', { name: 'Telefonla okutulacak QR kod' })).toBeVisible();
  await expect(status).toHaveText('Telefon bekleniyor');

  // The phone reads the code with the same account.
  const phone = phoneFor(page, session);
  expect((await phone.claim()).status()).toBe(200);
  await expect(status).toHaveText('Telefon bağlandı');

  // Two works: drafted, put and completed one after the other.
  const titles = ['Kıyıda Sabah', 'Gece Pazarı'];
  const tickets = [];
  for (const title of titles) {
    const ticket = await phone.draft(title);
    await phone.upload(ticket);
    tickets.push(ticket);
  }

  // The dialog follows along until both are ready.
  await expect(status).toHaveText('2 eser hazır', { timeout: 60_000 });
  const listed = dialog.getByRole('list', { name: 'Bu oturumda eklenen eserler' });
  await expect(listed.getByRole('listitem')).toHaveText([
    /Kıyıda Sabah\s*Hazır/,
    /Gece Pazarı\s*Hazır/,
  ]);
  await phone.complete(tickets.map((ticket) => ticket.artwork.id));

  // Behind the dialog the portfolio has caught up.
  await dialog.getByRole('button', { name: 'Kapat' }).click();
  await expect(dialog).toBeHidden();
  const wall = page.locator('[data-block="Gallery"]');
  await expect(wall.locator('[data-slot="artwork-image"]')).toHaveCount(2);

  // And a visitor sees both.
  const visitor = await browser.newContext();
  try {
    const other = await visitor.newPage();
    await other.goto(`/@${username}`);
    const theirs = other.locator('[data-block="Gallery"]');
    await expect(theirs.locator('[data-slot="artwork-image"]')).toHaveCount(2);
    for (const title of titles) {
      await expect(theirs.getByRole('img', { name: new RegExp(`^${title}, `) })).toBeVisible();
    }
  } finally {
    await visitor.close();
  }
});
