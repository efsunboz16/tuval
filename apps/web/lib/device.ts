/**
 * Phone or computer (ARCHITECTURE.md §8.2): on a phone a QR code is no use, so the upload
 * link is offered as a button; on a computer, the other way round.
 */

/** From the user agent alone: what the server can tell. iPadOS passes for a Mac here. */
export function isMobileUserAgent(agent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(agent);
}

/**
 * In the browser: the user agent (or a Mac with touch points, which is an iPad) and a coarse
 * pointer have to agree, so a touch laptop still counts as a computer.
 */
export function isMobileBrowser(): boolean {
  const agent = navigator.userAgent;
  const mobileAgent =
    isMobileUserAgent(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  return mobileAgent && window.matchMedia('(pointer: coarse)').matches;
}
