import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';
import { makeLiveClub } from './platform-admin';

// Live events (ROADMAP 11.1–11.8): a club admin picks the type, fills in the wizard and
// publishes (its event post reaches the club page); opens the lobby, which shows a QR
// code and a six-digit code; two people join with the code and land in their room; the
// lobby lists them by itself (the live channel). The admin starts the drawing and from
// there the evening runs by itself: the rooms count down with "upload photo", the stage
// counts who has sent theirs; once both are in, "voting begins", the works come up one by
// one and each moves on as soon as it has every vote (a phone's five bands), a reload of
// the stage picks up on the same slide; ten seconds after the last work the places come
// out on the stage from the last up, then the podium; the rooms show each their place;
// the event's page becomes its archive and the club gets the results post. Screenshots of
// each step at both widths (the stage also at 1920 × 1080) go with the report.

const HOUR = 60 * 60 * 1000;

// A small JPEG work: the photo and, standing in for the phone's correction, the same file.
const WORK = readFileSync(path.join(import.meta.dirname, 'fixtures', 'work.jpg'));
const workFile = {
  mime: 'image/jpeg',
  bytes: WORK.length,
  width: 800,
  height: 600,
  sha256: createHash('sha256').update(WORK).digest('hex'),
};

/** What the app does to send a live event's work (ROADMAP 11.3), as the person on `page`. */
async function sendWork(page: Page, eventId: string) {
  const headers = { origin: new URL(page.url()).origin };
  const begun = await page.request.post(`/api/v1/live-events/${eventId}/submissions`, {
    headers,
    data: { file: workFile, preview: workFile, suggestedCorners: null },
  });
  expect(begun.status()).toBe(201);
  const ticket = (await begun.json()) as {
    artworkId: string;
    upload: { url: string; headers: Record<string, string> };
    previewUpload: { url: string; headers: Record<string, string> };
  };
  for (const target of [ticket.upload, ticket.previewUpload]) {
    const put = await page.request.put(target.url, { headers: target.headers, data: WORK });
    expect(put.ok()).toBe(true);
  }
  const done = await page.request.post(`/api/v1/live-events/${eventId}/submissions/complete`, {
    headers,
    data: { artworkId: ticket.artworkId },
  });
  expect(done.status()).toBe(200);
}

/** "2026-06-09T18:30" in Istanbul (UTC+3), as the date fields take it. */
const istanbulInput = (date: Date) =>
  new Date(date.getTime() + 3 * HOUR).toISOString().slice(0, 16);

test('a live event is set up in the wizard, published, its lobby opened and joined by code', async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.setTimeout(300_000);
  const shot = (name: string) =>
    page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });

  await createAccount(page, request, `Kurucu ${uniqueSurname('Can')}`, 'live-event-owner');
  const club = await makeLiveClub(page, `Çizim Kulübü ${uniqueSurname('Atolye')}`);

  // The type and title start the draft.
  await page.goto(`/kulupler/${club.slug}/yonetim/etkinlikler`);
  await expect(page.getByRole('radio', { name: 'Canlı çizim' })).toBeChecked();
  await shot('1-type');
  const title = `Canlı Çizim ${uniqueSurname('Natur')}`;
  await page.getByLabel('Etkinliğin adı').fill(title);
  await page.getByRole('button', { name: 'Taslağı başlat' }).click();
  await expect(page).toHaveURL(/\/yonetim\/etkinlikler\/[0-9a-f-]{36}$/);

  await page.getByLabel('Açıklama').fill('Bir saatte bir natürmort.\n\nKâğıt ve kalem bizden.');
  await page.getByLabel('Yer', { exact: true }).fill('Resim atölyesi');
  await shot('2-info');
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=kapsam/);
  await page.getByRole('radio', { name: 'Tüm kullanıcılar' }).check();
  await page.getByLabel('Kontenjan').fill('50');
  await page.getByLabel('Başlangıç').fill(istanbulInput(new Date(Date.now() + 24 * HOUR)));
  await shot('3-scope');
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=sureler/);
  await page.getByLabel('Çizim süresi (dakika)').fill('40');
  await shot('4-durations');
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=onizleme/);
  const preview = page.locator('[data-slot=live-event-preview]');
  await expect(preview.getByText('Resim atölyesi')).toBeVisible();
  await expect(preview.getByText('40 dakika')).toBeVisible();
  await shot('5-preview');
  await page.getByRole('button', { name: 'Yayınla' }).click();
  await expect(page.locator('[data-slot=live-event-status]')).toHaveAttribute(
    'data-status',
    'published',
  );

  // Its event post is on the club page, with the way to join.
  await page.goto(`/kulupler/${club.slug}`);
  await expect(page.getByRole('link', { name: title }).first()).toBeVisible();
  await page.goto(`/kulupler/${club.slug}?sekme=etkinlikler`);
  await expect(page.locator('[data-slot=live-event-card]').getByText(title)).toBeVisible();

  // The lobby: a code and a QR code.
  await page.goto(`/kulupler/${club.slug}/yonetim/etkinlikler`);
  await page.getByRole('link', { name: title, exact: true }).click();
  await page.getByRole('link', { name: /Lobi/ }).click();
  await page.getByRole('button', { name: 'Lobiyi aç' }).click();
  const codeText = await page.locator('[data-slot=live-event-code]').getAttribute('aria-label');
  expect(codeText).toMatch(/^\d{6}$/);
  await expect(page.getByRole('img', { name: 'Etkinlik sayfasının QR kodu' })).toBeVisible();
  await shot('6-lobby');

  // Someone from outside the club joins with the code, and lands in their room.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await createAccount(guestPage, request, `Ressam ${uniqueSurname('Su')}`, 'live-event-guest');
  await guestPage.goto('/etkinlikler/katil');
  await guestPage.getByLabel('Katılım kodu').fill(codeText ?? '');
  await guestPage.getByRole('button', { name: 'Katıl' }).click();
  // The first visit may compile the room in development: a longer wait.
  await expect(guestPage).toHaveURL(/\/etkinlikler\/[^/]+\/oda$/, { timeout: 30_000 });
  await expect(guestPage.getByText('Katıldın', { exact: true })).toBeVisible();
  await guestPage.screenshot({ path: testInfo.outputPath('7-room-waiting.png'), fullPage: true });

  // A second person joins too: two works, so each has one to vote on.
  const second = await browser.newContext();
  const secondPage = await second.newPage();
  await createAccount(secondPage, request, `Ressam ${uniqueSurname('Ay')}`, 'live-event-second');
  await secondPage.goto('/etkinlikler/katil');
  await secondPage.getByLabel('Katılım kodu').fill(codeText ?? '');
  await secondPage.getByRole('button', { name: 'Katıl' }).click();
  await expect(secondPage).toHaveURL(/\/oda$/, { timeout: 30_000 });

  // The lobby lists them without reloading; so does the stage.
  await expect(page.locator('[data-slot=live-event-participants] li')).toHaveCount(2, {
    timeout: 5_000,
  });
  await shot('8-lobby-joined');
  const stage = await page.context().newPage();
  await stage.setViewportSize(page.viewportSize() ?? { width: 1440, height: 900 });
  const eventSlug = /etkinlikler\/([^/?#]+)/.exec(
    (await page.getByRole('link', { name: 'Sahneyi aç' }).getAttribute('href')) ?? '',
  )?.[1];
  await stage.goto(`/etkinlikler/${eventSlug}/sahne`);
  await expect(stage.locator('[data-slot=live-event-code]')).toHaveAttribute(
    'aria-label',
    codeText ?? '',
  );
  await stage.screenshot({ path: testInfo.outputPath('8b-stage-lobby.png') });

  // The drawing starts; the rooms show the countdown and "upload photo", live.
  await page.getByRole('button', { name: 'Çizimi başlat' }).click();
  await page.getByRole('button', { name: 'Evet, başlat' }).click();
  const countdown = page.locator('[data-slot=live-event-countdown]');
  await expect(countdown).toHaveText(/^(40|39):\d\d$/);
  const guestStatus = guestPage.locator('[data-slot=live-event-room-status]');
  await expect(guestStatus).toHaveText('Çizim sürüyor', { timeout: 3_000 });
  await expect(guestPage.locator('[data-slot=live-event-room-countdown]')).toHaveText(
    /^(40|39):\d\d$/,
  );
  await expect(secondPage.getByRole('button', { name: 'Fotoğraf yükle' })).toBeVisible({
    timeout: 3_000,
  });
  await shot('9-drawing');
  await secondPage.screenshot({ path: testInfo.outputPath('10-room-drawing.png'), fullPage: true });

  // The stage counts down too, and who has sent their photo.
  await expect(stage.locator('[data-slot=live-event-countdown]')).toHaveText(/^(40|39):\d\d$/, {
    timeout: 3_000,
  });
  const uploaded = stage.locator('[data-slot=live-event-uploaded]');
  await expect(uploaded).toHaveText('0 / 2 kişi yükledi');
  await page.getByRole('button', { name: 'Süreyi 5 dakika uzat' }).click();
  await expect(guestPage.locator('[data-slot=live-event-room-countdown]')).toHaveText(
    /^(45|44):\d\d$/,
    { timeout: 3_000 },
  );

  // Works come in; the organiser's list and the stage's count follow without reloading.
  const eventId = /etkinlikler\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
  await sendWork(guestPage, eventId);
  await expect(uploaded).toHaveText('1 / 2 kişi yükledi', { timeout: 3_000 });
  await stage.screenshot({ path: testInfo.outputPath('9a-stage-drawing.png') });
  // The second sends from the room, as a phone without the app does (11.6): the camera
  // input, the photo shown, sent straight to storage.
  const sendPanel = secondPage.locator('[data-slot=live-event-send]');
  await secondPage
    .locator('[data-slot=live-event-camera]')
    .setInputFiles(path.join(import.meta.dirname, 'fixtures', 'work.jpg'));
  await expect(sendPanel.getByRole('img', { name: 'Gönderilecek fotoğrafın' })).toBeVisible();
  await secondPage.screenshot({ path: testInfo.outputPath('9c-room-photo.png'), fullPage: true });
  await sendPanel.getByRole('button', { name: 'Gönder' }).click();

  // Both are in: photos close and "voting begins", on the stage and in the rooms.
  await expect(stage.locator('[data-slot=live-event-intro]')).toBeVisible({ timeout: 15_000 });
  await expect(secondPage.getByText('Oylama başlıyor', { exact: true })).toBeVisible({
    timeout: 3_000,
  });
  await stage.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished)),
  );
  await stage.screenshot({ path: testInfo.outputPath('11-stage-intro.png') });
  await secondPage.screenshot({ path: testInfo.outputPath('11b-room-intro.png'), fullPage: true });

  // The works come up one by one on the stage, nameless, with how many have scored it.
  const slideLabel = stage.locator('[data-slot=live-event-slide]');
  await expect(slideLabel).toHaveText('1 / 2', { timeout: 10_000 });
  await expect(stage.locator('[data-slot=live-event-votes]')).toHaveText('0 / 1 oy');
  await expect(stage.getByRole('img', { name: 'Oylanan eser, 1. sırada' })).toBeVisible();
  await stage.screenshot({ path: testInfo.outputPath('12-stage-slide.png') });
  await shot('12b-vote-panel');

  /** Votes as the app does for the work on the stage, unless it is the voter's own. */
  async function voteByApp(voter: Page) {
    const res = await voter.request.get(`/api/v1/live-events/${eventId}/state`);
    const state = (await res.json()) as {
      viewer: { ownSlide: boolean };
      voting: { slide: { submissionId: string } | null };
    };
    if (state.viewer.ownSlide || !state.voting.slide) return false;
    const cast = await voter.request.post(`/api/v1/live-events/${eventId}/votes`, {
      headers: { origin: new URL(voter.url()).origin },
      data: { submissionId: state.voting.slide.submissionId, score: 4 },
    });
    expect(cast.status()).toBe(201);
    return true;
  }
  /**
   * The slide's one voter scores it: the room's bands when it is the second's to score,
   * else the guest through the app. Every vote in, the next work comes up at once.
   */
  async function scoreSlide(shotName: string) {
    const room = secondPage.locator('[data-slot=live-event-room-vote]');
    const band = room.getByRole('button', { name: '4 puan' });
    const own = room.getByText('Bu senin eserin');
    await expect(band.or(own)).toBeVisible({ timeout: 5_000 });
    await secondPage.screenshot({ path: testInfo.outputPath(`${shotName}.png`), fullPage: true });
    if (await band.isVisible()) await band.click();
    else expect(await voteByApp(guestPage)).toBe(true);
  }
  await scoreSlide('12c-room-vote');
  await expect(slideLabel).toHaveText('2 / 2', { timeout: 5_000 });
  // A reload of the stage picks up on it; paused from the keyboard, still paused after one.
  await stage.reload();
  await expect(slideLabel).toHaveText('2 / 2');
  await stage.locator('body').press(' ');
  await expect(stage.getByText('Duraklatıldı', { exact: true })).toBeVisible({ timeout: 3_000 });
  await stage.screenshot({ path: testInfo.outputPath('13-stage-paused.png') });
  await stage.reload();
  await expect(stage.getByText('Duraklatıldı', { exact: true })).toBeVisible();
  await stage.getByRole('button', { name: 'Devam et' }).click();
  await scoreSlide('12d-room-vote');

  // Every work scored: ten seconds, then the places come out from the last up, by
  // themselves; phones see nothing ahead of the stage. Shots also at the projector's 1080p.
  await expect(stage.getByText('Tüm eserler oylandı')).toBeVisible({ timeout: 5_000 });
  await stage.screenshot({ path: testInfo.outputPath('14-stage-done.png') });
  const projector = testInfo.project.name === 'desktop';
  const shotStage = async (name: string) => {
    // The reveal hangs the work and brings the label in after it: shoot once it has.
    await stage.evaluate(() =>
      Promise.all(document.getAnimations().map((animation) => animation.finished)),
    );
    await stage.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    if (!projector) return;
    const size = stage.viewportSize();
    await stage.setViewportSize({ width: 1920, height: 1080 });
    await stage.screenshot({ path: testInfo.outputPath(`${name}-1080p.png`) });
    if (size) await stage.setViewportSize(size);
  };
  const resultsOf = async (viewer: Page) =>
    (
      (await (await viewer.request.get(`/api/v1/live-events/${eventId}/state`)).json()) as {
        results: { revealed: number; placings: { rank: number }[] } | null;
      }
    ).results;
  expect(await resultsOf(guestPage)).toBeNull();
  await expect(stage.locator('[data-slot=live-event-place]')).toHaveAttribute('data-rank', '2', {
    timeout: 15_000,
  });
  expect((await resultsOf(guestPage))?.placings.map((p) => p.rank)).toEqual([2]);
  await shotStage('15-stage-second');
  // The room follows the stage: the second place, nothing beyond it.
  const roomResults = secondPage.locator('[data-slot=live-event-room-results]');
  await expect(roomResults.locator('li')).toHaveCount(1, { timeout: 5_000 });
  await secondPage.screenshot({
    path: testInfo.outputPath('15b-room-results.png'),
    fullPage: true,
  });
  await expect(stage.locator('[data-slot=live-event-place]')).toHaveAttribute('data-rank', '1', {
    timeout: 10_000,
  });
  await shotStage('15c-stage-first');
  await expect(stage.locator('[data-slot=live-event-podium]')).toBeVisible({ timeout: 15_000 });
  await shotStage('16-stage-podium');
  // A reload keeps the finished show.
  await stage.reload();
  await expect(stage.locator('[data-slot=live-event-podium]')).toBeVisible();
  await stage.close();
  // Each room shows its own place.
  await expect(secondPage.locator('[data-slot=live-event-own-place]')).toContainText(/[12]\./, {
    timeout: 5_000,
  });
  await secondPage.screenshot({ path: testInfo.outputPath('16b-room-final.png'), fullPage: true });

  // The organiser shares the results with the club, once.
  await page.getByRole('button', { name: 'Kulüpte paylaş' }).click();
  await expect(page.getByRole('link', { name: 'paylaşımı aç' })).toBeVisible();
  await shot('17-finished');

  // The event's page is its archive: the places, and each their own.
  await guestPage.goto(`/etkinlikler/${eventSlug}`);
  const archive = guestPage.locator('[data-slot=live-event-results]');
  await expect(archive.locator('li')).toHaveCount(2);
  await expect(guestPage.locator('[data-slot=live-event-mine]')).toContainText(
    /2 eser arasında [12]\. oldun/,
  );
  await expect(archive.getByRole('link', { name: 'Kulüpteki sonuç paylaşımı' })).toBeVisible();
  await guestPage.screenshot({ path: testInfo.outputPath('18-archive.png'), fullPage: true });
  await guest.close();
  await second.close();

  // Listed under the competitions (cached for a minute, so other events may show
  // before this one; the API tests check what is listed).
  await page.goto('/yarismalar#etkinlikler');
  await expect(page.locator('#etkinlikler [data-slot=live-event-card]').first()).toBeVisible();
  await page.locator('#etkinlikler').screenshot({ path: testInfo.outputPath('9-list.png') });
});
