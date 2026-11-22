/**
 * The camera's largest photo size (DIGITIZATION.md §3: highest resolution). Android lists
 * "4000x3000"-style sizes; iOS lists presets, where "Photo" is the full sensor.
 */
export function largestPictureSize(sizes: readonly string[]): string | undefined {
  let best: { size: string; area: number } | undefined;
  for (const size of sizes) {
    const match = /^(\d+)x(\d+)$/.exec(size);
    if (!match) continue;
    const area = Number(match[1]) * Number(match[2]);
    if (!best || area > best.area) best = { size, area };
  }
  return best?.size ?? (sizes.includes('Photo') ? 'Photo' : undefined);
}
