/**
 * Checks on the live camera picture before the shot (DIGITIZATION.md §3.4): blur, glare,
 * burnt-out highlights and a dark exposure. The measures follow the server's quality score
 * (apps/digitizer/pipeline/quality.py) so a warning here means the same thing as a retake
 * tip there, and the issue codes are the same ones.
 *
 * `analyzeFrame` runs on the camera thread (a worklet) over a small preview frame, so it
 * reads a sparse grid of pixels, not all of them.
 */

export type LiveIssueCode = 'BLUR' | 'GLARE' | 'OVEREXPOSED' | 'UNDEREXPOSED';

/** In the order they are shown: a dark picture also reads as blurry, so it comes first. */
export const LIVE_ISSUE_CODES: readonly LiveIssueCode[] = [
  'UNDEREXPOSED',
  'GLARE',
  'OVEREXPOSED',
  'BLUR',
];

export interface FrameMetrics {
  /** Variance of the Laplacian of luminance on the analysis grid: higher is sharper. */
  sharpness: number;
  /** Share of samples, in percent, with every channel blown out (server: `glare_blobs`). */
  glarePct: number;
  /** Share of samples, in percent, whose luminance is at the top of the range. */
  brightPct: number;
  /** Mean luminance, 0..255. */
  meanLuma: number;
}

export interface FrameThresholds {
  /** Under this sharpness the picture is blurry. Preview frames, not the server's scale. */
  blurBelow: number;
  glareWarnPct: number;
  /** Burnt-out highlights that are not glare (coloured clipping), like `clipWarnPct`. */
  clipWarnPct: number;
  /** A mean luminance under this is too dark to see the work. */
  darkMeanBelow: number;
}

/**
 * Tuned on a phone with the dev overlay's live numbers (ROADMAP 9.5, 2026-11-27, Xiaomi
 * 2311DRK48G): a printed page held still read ~2500, the same page out of focus ~1300;
 * glare read 0.12–0.15 % in room light and ~2.1 % facing a lamp. The blur line sits near
 * the blurry end so a sharp but low-texture work (a wash, a flat field) is not called
 * blurry. Preview frames are small and sharpened by the camera, so these are not the
 * server's numbers (blur < 60 at a 1024 px long edge). One phone and one scene so far:
 * re-check on others.
 */
export const FRAME_THRESHOLDS: FrameThresholds = {
  blurBelow: 1600,
  glareWarnPct: 0.5,
  clipWarnPct: 2,
  darkMeanBelow: 45,
};

/** Every channel at or above this is blown out (server: `GLARE_LEVEL`). */
const GLARE_LEVEL = 250;
/** Luminance at or above this is clipped (server: `grey >= 252`). */
const BRIGHT_LEVEL = 252;
/** The grid's long side, in samples: about 320 × 240 for a 4:3 frame. */
const GRID_LONG_EDGE = 320;

export type PixelLayout = 'rgba' | 'rgb';

/**
 * Metrics of one frame of 8-bit RGB(A) pixels. Luminance is (R + 2G + B) / 4, the same for
 * RGBA and BGRA, so the channel order the camera hands over does not matter.
 */
export function analyzeFrame(
  pixels: Uint8Array,
  width: number,
  height: number,
  bytesPerRow: number,
  layout: PixelLayout,
): FrameMetrics {
  'worklet';
  const bpp = layout === 'rgba' ? 4 : 3;
  const step = Math.max(1, Math.floor(Math.max(width, height) / GRID_LONG_EDGE));
  const cols = Math.floor(width / step);
  const rows = Math.floor(height / step);
  if (cols < 3 || rows < 3) return { sharpness: 0, glarePct: 0, brightPct: 0, meanLuma: 0 };

  const luma = new Float32Array(cols * rows);
  let glare = 0;
  let bright = 0;
  let sum = 0;
  for (let r = 0; r < rows; r++) {
    const rowStart = r * step * bytesPerRow;
    for (let c = 0; c < cols; c++) {
      const i = rowStart + c * step * bpp;
      const a = pixels[i] ?? 0;
      const g = pixels[i + 1] ?? 0;
      const b = pixels[i + 2] ?? 0;
      const y = (a + 2 * g + b) / 4;
      luma[r * cols + c] = y;
      sum += y;
      if (y >= BRIGHT_LEVEL) bright++;
      if (a >= GLARE_LEVEL && g >= GLARE_LEVEL && b >= GLARE_LEVEL) glare++;
    }
  }

  // 4-neighbour Laplacian on the grid, as cv2.Laplacian on a downscaled image.
  let lapSum = 0;
  let lapSq = 0;
  let n = 0;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const k = r * cols + c;
      const lap =
        (luma[k - 1] ?? 0) +
        (luma[k + 1] ?? 0) +
        (luma[k - cols] ?? 0) +
        (luma[k + cols] ?? 0) -
        4 * (luma[k] ?? 0);
      lapSum += lap;
      lapSq += lap * lap;
      n++;
    }
  }
  const lapMean = lapSum / n;
  const total = cols * rows;
  return {
    sharpness: lapSq / n - lapMean * lapMean,
    glarePct: (glare / total) * 100,
    brightPct: (bright / total) * 100,
    meanLuma: sum / total,
  };
}

/** The problems a frame shows, in display order. */
export function frameIssues(
  metrics: FrameMetrics,
  thresholds: FrameThresholds = FRAME_THRESHOLDS,
): LiveIssueCode[] {
  const found = new Set<LiveIssueCode>();
  const dark = metrics.meanLuma < thresholds.darkMeanBelow;
  if (dark) found.add('UNDEREXPOSED');
  if (metrics.glarePct >= thresholds.glareWarnPct) found.add('GLARE');
  if (metrics.brightPct - metrics.glarePct >= thresholds.clipWarnPct) found.add('OVEREXPOSED');
  // A dark frame is noisy and soft anyway; the light is the thing to fix.
  if (!dark && metrics.sharpness < thresholds.blurBelow) found.add('BLUR');
  return LIVE_ISSUE_CODES.filter((code) => found.has(code));
}

/** How many recent analyses are weighed, and how many must agree to show a problem. */
export const SETTLE_WINDOW = 3;
const SETTLE_VOTES = 2;

/**
 * The problems to show, from the latest analyses (oldest first): one that appears in most
 * of the window. A single shaky frame does not flash a warning, nor does one good frame
 * hide it.
 */
export function settledIssues(recent: readonly (readonly LiveIssueCode[])[]): LiveIssueCode[] {
  const window = recent.slice(-SETTLE_WINDOW);
  return LIVE_ISSUE_CODES.filter(
    (code) => window.filter((issues) => issues.includes(code)).length >= SETTLE_VOTES,
  );
}
