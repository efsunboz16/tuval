/**
 * Whether this browser is on a phone or tablet (ARCHITECTURE.md §8.2): there a QR code is no
 * use, so the "Eser ekle" dialog offers the same link as a button. Both the user agent and a
 * coarse pointer have to say so, so a touch laptop still gets the code. Browser only.
 */
export function isMobileBrowser(): boolean {
  const agent = navigator.userAgent;
  const mobileAgent =
    /Android|iPhone|iPad|iPod|Mobile/i.test(agent) ||
    // iPadOS reports itself as a Mac; its touch points give it away.
    (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  return mobileAgent && window.matchMedia('(pointer: coarse)').matches;
}
