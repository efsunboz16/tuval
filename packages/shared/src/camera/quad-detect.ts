/**
 * Live corner detection on the camera's preview frames (DIGITIZATION.md §3.1, ROADMAP 9.6a).
 *
 * A worklet, in plain loops over typed arrays, on a grid of about 160 × 120: the frame is
 * averaged down, each cell takes the strongest gradient of luminance and two colour
 * differences (a work can match the wall in lightness and differ in colour), the edges are
 * thinned, and straight lines are found with a Hough transform voting along each edge's
 * own direction. Every pair of near-horizontal lines with every pair of near-vertical ones
 * makes a candidate quad, scored as the server scores its own (apps/digitizer/pipeline/
 * detect.py): how much of the outline lies on an edge, the weakest side counting most,
 * times the square root of the area.
 *
 * This only guides the shot and seeds the server, which refines the corners at full
 * resolution and still decides about a plain backdrop round the work. Relative imports
 * only: the evaluation script runs this file under Node (scripts/eval-quad-detect.ts).
 */

import type { PixelLayout } from './frame-quality';

/** TL, TR, BR, BL as x0, y0, x1, y1, …, in the frame's pixels. */
export type Corners = [number, number, number, number, number, number, number, number];

export interface QuadDetection {
  corners: Corners;
  /** 0..1: the share of the outline on an edge (the server's `outline_support`). */
  confidence: number;
}

export interface QuadParams {
  /** The analysis grid's long side, in cells. */
  gridLongEdge: number;
  /** Weight of the two colour differences against luminance (server: Lab 1, 2, 2). */
  chromaWeight: number;
  /** A thinned gradient above this is an edge (Sobel on 0..255 channels). */
  edgeThreshold: number;
  /** Votes reach this far either side of an edge's own direction, in degrees. */
  voteSpreadDegrees: number;
  /** Lines kept per group (near-horizontal, near-vertical), strongest first. */
  linesPerGroup: number;
  /**
   * A side may lean this far from horizontal or vertical. Lines in between (a painting's
   * own diagonals) are left out, or they crowd the work's edges out of the groups.
   */
  maxSideTiltDegrees: number;
  /** A line needs this many votes, as a share of the grid's diagonal. */
  minLineShare: number;
  minAreaShare: number;
  maxAreaShare: number;
  minCornerAngleDegrees: number;
  areaWeight: number;
  /** A side along the frame's edge has no edge to find: partial credit. */
  borderSideCredit: number;
  minScore: number;
  /**
   * How far either side of a side its colours are compared, in cells. A work's edge has a
   * different colour on each side; a tile joint or a grain line is thin, the same both sides.
   */
  contrastReach: number;
  /** Colour difference across a side (luminance and weighted colour) that counts in full. */
  fullContrast: number;
  /** How far past each corner a side is followed, as a share of its length. */
  overrunShare: number;
  /** Weight of edge support past the corners: a joint runs on, a work's side stops. */
  overrunPenalty: number;
}

/** Tuned with scripts/eval-quad-detect.ts on the digitizer's evaluation sets. */
export const QUAD_PARAMS: QuadParams = {
  gridLongEdge: 120,
  chromaWeight: 2,
  edgeThreshold: 40,
  voteSpreadDegrees: 6,
  linesPerGroup: 6,
  maxSideTiltDegrees: 35,
  minLineShare: 0.12,
  minAreaShare: 0.08,
  maxAreaShare: 0.995,
  minCornerAngleDegrees: 45,
  areaWeight: 0.5,
  borderSideCredit: 0.25,
  minScore: 0.25,
  contrastReach: 5,
  fullContrast: 24,
  overrunShare: 0.25,
  overrunPenalty: 0.5,
};

const THETA_BINS = 180;

// The worklet compiler turns each worklet into a value that captures what it calls when it
// is defined, so a helper must come before the worklet that uses it (no hoisting).

/** Four points (x, y, …) as TL TR BR BL: by angle round the centre, TL nearest the origin. */
export function orderCorners(points: readonly number[]): number[] {
  'worklet';
  const cx = ((points[0] ?? 0) + (points[2] ?? 0) + (points[4] ?? 0) + (points[6] ?? 0)) / 4;
  const cy = ((points[1] ?? 0) + (points[3] ?? 0) + (points[5] ?? 0) + (points[7] ?? 0)) / 4;
  const order = [0, 1, 2, 3].sort(
    (i, j) =>
      Math.atan2((points[2 * i + 1] ?? 0) - cy, (points[2 * i] ?? 0) - cx) -
      Math.atan2((points[2 * j + 1] ?? 0) - cy, (points[2 * j] ?? 0) - cx),
  );
  let start = 0;
  let least = Infinity;
  for (let i = 0; i < 4; i++) {
    const k = order[i] ?? 0;
    const s = (points[2 * k] ?? 0) + (points[2 * k + 1] ?? 0);
    if (s < least) {
      least = s;
      start = i;
    }
  }
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const k = order[(start + i) % 4] ?? 0;
    out.push(points[2 * k] ?? 0, points[2 * k + 1] ?? 0);
  }
  return out;
}

export function quadArea(q: readonly number[]): number {
  'worklet';
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s += (q[2 * i] ?? 0) * (q[2 * j + 1] ?? 0) - (q[2 * j] ?? 0) * (q[2 * i + 1] ?? 0);
  }
  return Math.abs(s) / 2;
}

function plausible(
  q: readonly number[],
  w: number,
  h: number,
  margin: number,
  params: QuadParams,
  minCos: number,
): boolean {
  'worklet';
  for (let i = 0; i < 4; i++) {
    const x = q[2 * i] ?? 0;
    const y = q[2 * i + 1] ?? 0;
    if (x < -margin || y < -margin || x > w + margin || y > h + margin) return false;
  }
  // Convex, turning the same way at every corner.
  for (let i = 0; i < 4; i++) {
    const a = i;
    const b = (i + 1) % 4;
    const c = (i + 2) % 4;
    const ex = (q[2 * b] ?? 0) - (q[2 * a] ?? 0);
    const ey = (q[2 * b + 1] ?? 0) - (q[2 * a + 1] ?? 0);
    const fx = (q[2 * c] ?? 0) - (q[2 * b] ?? 0);
    const fy = (q[2 * c + 1] ?? 0) - (q[2 * b + 1] ?? 0);
    if (ex * fy - ey * fx <= 0) return false;
  }
  const area = quadArea(q);
  if (area < params.minAreaShare * w * h || area > params.maxAreaShare * w * h) return false;
  // Perspective bends right angles, but not past this.
  for (let i = 0; i < 4; i++) {
    const p = (i + 3) % 4;
    const nx = (i + 1) % 4;
    const ux = (q[2 * p] ?? 0) - (q[2 * i] ?? 0);
    const uy = (q[2 * p + 1] ?? 0) - (q[2 * i + 1] ?? 0);
    const vx = (q[2 * nx] ?? 0) - (q[2 * i] ?? 0);
    const vy = (q[2 * nx + 1] ?? 0) - (q[2 * i + 1] ?? 0);
    const cos = Math.abs(ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) + 1e-9);
    if (cos > minCos) return false;
  }
  return true;
}

/**
 * 0..1 for the four sides together: each side's colour contrast across it (up to
 * `fullContrast`), less the edge support where it runs on past its corners. Sides along the
 * frame's edge are left neutral, like `borderSideCredit`.
 */
function sideEvidence(
  q: readonly number[],
  support: Uint8Array,
  lum: Float32Array,
  cb: Float32Array,
  cr: Float32Array,
  w: number,
  h: number,
  params: QuadParams,
): number {
  'worklet';
  let total = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ax = q[2 * i] ?? 0;
    const ay = q[2 * i + 1] ?? 0;
    const bx = q[2 * j] ?? 0;
    const by = q[2 * j + 1] ?? 0;
    const length = Math.hypot(bx - ax, by - ay);
    if (length < 1) return 0;
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    // TL TR BR BL turn clockwise on screen: the inside is to the right of each side.
    const nx = -uy;
    const ny = ux;
    const reach = params.contrastReach;
    const count = Math.max(4, Math.floor(length / 2));
    let contrast = 0;
    let measured = 0;
    for (let s = 0; s < count; s++) {
      const t = 0.1 + (0.8 * s) / (count - 1);
      const px = ax + t * (bx - ax);
      const py = ay + t * (by - ay);
      const xi = Math.round(px + nx * reach);
      const yi = Math.round(py + ny * reach);
      const xo = Math.round(px - nx * reach);
      const yo = Math.round(py - ny * reach);
      if (xi < 0 || yi < 0 || xi >= w || yi >= h || xo < 0 || yo < 0 || xo >= w || yo >= h)
        continue;
      const ki = yi * w + xi;
      const ko = yo * w + xo;
      contrast +=
        Math.abs((lum[ki] ?? 0) - (lum[ko] ?? 0)) +
        Math.abs((cb[ki] ?? 0) - (cb[ko] ?? 0)) +
        Math.abs((cr[ki] ?? 0) - (cr[ko] ?? 0));
      measured++;
    }
    let side = measured < count / 2 ? 0.5 : Math.min(1, contrast / measured / params.fullContrast);

    // Past each corner, along the side's own line.
    const overrun = Math.max(2, Math.round(params.overrunShare * length));
    let on = 0;
    let seen = 0;
    for (let s = 1; s <= overrun; s++) {
      for (const [x0, y0, dir] of [
        [ax, ay, -1],
        [bx, by, 1],
      ] as const) {
        const x = Math.round(x0 + dir * s * ux);
        const y = Math.round(y0 + dir * s * uy);
        if (x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2) continue;
        on += support[y * w + x] ?? 0;
        seen++;
      }
    }
    if (seen > 0) side *= 1 - params.overrunPenalty * (on / seen);
    total += side;
  }
  return total / 4;
}

/** Share of the outline on an edge, per side, the weakest side counting half. */
function outlineSupport(
  q: readonly number[],
  support: Uint8Array,
  w: number,
  h: number,
  borderCredit: number,
): number {
  'worklet';
  let sum = 0;
  let least = 1;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ax = q[2 * i] ?? 0;
    const ay = q[2 * i + 1] ?? 0;
    const bx = q[2 * j] ?? 0;
    const by = q[2 * j + 1] ?? 0;
    const count = Math.max(2, Math.floor(Math.hypot(bx - ax, by - ay)));
    let total = 0;
    for (let s = 0; s < count; s++) {
      // Corners themselves are often rounded off.
      const t = 0.03 + (0.94 * s) / (count - 1);
      const x = Math.round(ax + t * (bx - ax));
      const y = Math.round(ay + t * (by - ay));
      if (x > 1 && y > 1 && x < w - 2 && y < h - 2) total += support[y * w + x] ?? 0;
      else total += borderCredit;
    }
    const side = total / count;
    sum += side;
    if (side < least) least = side;
  }
  return 0.5 * (sum / 4) + 0.5 * least;
}

/**
 * The work's quad in one RGB(A) frame, or null when nothing quad-shaped stands out.
 */
export function detectQuad(
  pixels: Uint8Array,
  width: number,
  height: number,
  bytesPerRow: number,
  layout: PixelLayout,
  // Required: a default (QUAD_PARAMS) would not reach the camera thread with the worklet.
  params: QuadParams,
): QuadDetection | null {
  'worklet';
  const bpp = layout === 'rgba' ? 4 : 3;
  const step = Math.max(1, Math.round(Math.max(width, height) / params.gridLongEdge));
  const cols = Math.floor(width / step);
  const rows = Math.floor(height / step);
  if (cols < 8 || rows < 8) return null;
  const n = cols * rows;

  // 1. Average each cell (every other pixel of it) into luminance and two colour differences.
  const lum = new Float32Array(n);
  const cb = new Float32Array(n);
  const cr = new Float32Array(n);
  const sub = Math.max(1, Math.floor(step / 2));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sr = 0;
      let sg = 0;
      let sbl = 0;
      let count = 0;
      for (let dy = 0; dy < step; dy += sub) {
        const rowStart = (r * step + dy) * bytesPerRow;
        for (let dx = 0; dx < step; dx += sub) {
          const i = rowStart + (c * step + dx) * bpp;
          sr += pixels[i]!;
          sg += pixels[i + 1]!;
          sbl += pixels[i + 2]!;
          count++;
        }
      }
      const red = sr / count;
      const green = sg / count;
      const blue = sbl / count;
      const y = (red + 2 * green + blue) / 4;
      const k = r * cols + c;
      lum[k] = y;
      // Channel order (RGBA or BGRA) swaps these two, which does not change the strongest.
      cb[k] = (blue - y) * params.chromaWeight;
      cr[k] = (red - y) * params.chromaWeight;
    }
  }

  // 2. Sobel per channel; each cell keeps the strongest.
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const mag = new Float32Array(n);
  const channels = [lum, cb, cr];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const k = r * cols + c;
      let bestX = 0;
      let bestY = 0;
      let best = -1;
      for (const ch of channels) {
        const tl = ch[k - cols - 1]!;
        const t = ch[k - cols]!;
        const tr = ch[k - cols + 1]!;
        const l = ch[k - 1]!;
        const rt = ch[k + 1]!;
        const bl = ch[k + cols - 1]!;
        const b = ch[k + cols]!;
        const br = ch[k + cols + 1]!;
        const dx = tr + 2 * rt + br - (tl + 2 * l + bl);
        const dy = bl + 2 * b + br - (tl + 2 * t + tr);
        const m = dx * dx + dy * dy;
        if (m > best) {
          best = m;
          bestX = dx;
          bestY = dy;
        }
      }
      gx[k] = bestX;
      gy[k] = bestY;
      mag[k] = Math.sqrt(best);
    }
  }

  // 3. Thin: keep cells that are the strongest across their own edge (non-maximum suppression).
  const edge = new Uint8Array(n);
  const edgeList: number[] = [];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const k = r * cols + c;
      const m = mag[k] ?? 0;
      if (m < params.edgeThreshold) continue;
      const ax = Math.abs(gx[k] ?? 0);
      const ay = Math.abs(gy[k] ?? 0);
      let o: number;
      if (ax > 2.414 * ay) o = 1;
      else if (ay > 2.414 * ax) o = cols;
      else o = (gx[k] ?? 0) * (gy[k] ?? 0) > 0 ? cols + 1 : cols - 1;
      if (m >= (mag[k - o] ?? 0) && m >= (mag[k + o] ?? 0)) {
        edge[k] = 1;
        edgeList.push(k);
      }
    }
  }
  if (edgeList.length < 20) return null;

  // 4. Hough: x cos θ + y sin θ = ρ, voting near each edge's own normal direction.
  const diagonal = Math.hypot(cols, rows);
  const rhoBins = 2 * Math.ceil(diagonal) + 1;
  const rhoOffset = Math.ceil(diagonal);
  const acc = new Int32Array(THETA_BINS * rhoBins);
  const cosT = new Float32Array(THETA_BINS);
  const sinT = new Float32Array(THETA_BINS);
  for (let t = 0; t < THETA_BINS; t++) {
    cosT[t] = Math.cos((t * Math.PI) / THETA_BINS);
    sinT[t] = Math.sin((t * Math.PI) / THETA_BINS);
  }
  const spread = Math.round((params.voteSpreadDegrees * THETA_BINS) / 180);
  for (const k of edgeList) {
    const x = k % cols;
    const y = (k - x) / cols;
    let angle = Math.atan2(gy[k] ?? 0, gx[k] ?? 0);
    if (angle < 0) angle += Math.PI;
    const centre = Math.round((angle * THETA_BINS) / Math.PI);
    for (let d = -spread; d <= spread; d++) {
      // Past 0° or 180° the same line reads as θ ± 180° with ρ negated, which computing ρ
      // at the wrapped θ already gives.
      let t = centre + d;
      if (t < 0) t += THETA_BINS;
      else if (t >= THETA_BINS) t -= THETA_BINS;
      const rho = x * (cosT[t] ?? 0) + y * (sinT[t] ?? 0);
      const bin = t * rhoBins + Math.round(rho) + rhoOffset;
      acc[bin] = (acc[bin] ?? 0) + 1;
    }
  }

  // 5. Peaks, strongest first, apart from each other; split by orientation. A line that is
  // not at a whole degree spreads its votes over neighbouring bins, so each bin is read
  // with its 3 × 3 neighbourhood.
  // Only bins that could reach the threshold are summed: a peak's neighbourhood holds at
  // most nine bins, so one of them has at least a ninth of the votes.
  const minVotes = params.minLineShare * diagonal;
  const seed = minVotes / 9;
  const summed = new Int32Array(acc.length);
  const peaks: number[] = [];
  for (let i = 0; i < acc.length; i++) {
    if ((acc[i] ?? 0) < seed) continue;
    const t = Math.floor(i / rhoBins);
    const r = i - t * rhoBins;
    if (r < 1 || r >= rhoBins - 1) continue;
    let s = 0;
    for (let dt = -1; dt <= 1; dt++) {
      const tt = t + dt;
      if (tt < 0 || tt >= THETA_BINS) continue;
      const row = tt * rhoBins + r;
      s += (acc[row - 1] ?? 0) + (acc[row] ?? 0) + (acc[row + 1] ?? 0);
    }
    summed[i] = s;
    if (s >= minVotes) peaks.push(i);
  }
  peaks.sort((a, b) => (summed[b] ?? 0) - (summed[a] ?? 0));
  const horizontal: number[][] = [];
  const vertical: number[][] = [];
  const taken: number[][] = [];
  for (const p of peaks) {
    if (horizontal.length >= params.linesPerGroup && vertical.length >= params.linesPerGroup) break;
    const t = Math.floor(p / rhoBins);
    const rho = (p % rhoBins) - rhoOffset;
    let near = false;
    for (const q of taken) {
      let dt = Math.abs(t - (q[0] ?? 0));
      let dr = Math.abs(rho - (q[1] ?? 0));
      if (dt > THETA_BINS / 2) {
        // θ and θ ± 180° are the same line with ρ flipped.
        dt = THETA_BINS - dt;
        dr = Math.abs(rho + (q[1] ?? 0));
      }
      if (dt <= 5 && dr <= 4) {
        near = true;
        break;
      }
    }
    if (near) continue;
    taken.push([t, rho]);
    const line = [cosT[t] ?? 0, sinT[t] ?? 0, rho];
    // θ is the normal's angle: near 90° is a near-horizontal line, near 0° or 180° vertical.
    const degrees = (t * 180) / THETA_BINS;
    const group =
      Math.abs(degrees - 90) <= params.maxSideTiltDegrees
        ? horizontal
        : Math.min(degrees, 180 - degrees) <= params.maxSideTiltDegrees
          ? vertical
          : null;
    if (group && group.length < params.linesPerGroup) group.push(line);
  }
  if (horizontal.length < 2 || vertical.length < 2) return null;

  // 6. Every 2 × 2 combination, scored on the dilated edge map.
  const support = new Uint8Array(n);
  for (const k of edgeList) {
    const x = k % cols;
    const y = (k - x) / cols;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < cols && yy < rows) support[yy * cols + xx] = 1;
      }
    }
  }

  let bestScore = -1;
  let bestQuad: number[] | null = null;
  let bestOutline = 0;
  const minCos = Math.cos((params.minCornerAngleDegrees * Math.PI) / 180);
  const margin = 0.02 * Math.max(cols, rows);
  for (let a = 0; a < horizontal.length; a++) {
    for (let b = a + 1; b < horizontal.length; b++) {
      for (let c = 0; c < vertical.length; c++) {
        for (let d = c + 1; d < vertical.length; d++) {
          const pts: number[] = [];
          const h1 = horizontal[a] ?? [];
          const h2 = horizontal[b] ?? [];
          const v1 = vertical[c] ?? [];
          const v2 = vertical[d] ?? [];
          let ok = true;
          for (const hl of [h1, h2]) {
            for (const vl of [v1, v2]) {
              const det = (hl[0] ?? 0) * (vl[1] ?? 0) - (hl[1] ?? 0) * (vl[0] ?? 0);
              if (Math.abs(det) < 1e-6) {
                ok = false;
                break;
              }
              pts.push(
                ((hl[2] ?? 0) * (vl[1] ?? 0) - (hl[1] ?? 0) * (vl[2] ?? 0)) / det,
                ((hl[0] ?? 0) * (vl[2] ?? 0) - (hl[2] ?? 0) * (vl[0] ?? 0)) / det,
              );
            }
            if (!ok) break;
          }
          if (!ok) continue;
          const quad = orderCorners(pts);
          if (!plausible(quad, cols, rows, margin, params, minCos)) continue;
          // Each factor is at most 1, so a quad whose area alone, then area and outline,
          // cannot beat the best is not measured further (the phone has no JIT).
          const areaFactor = Math.pow(quadArea(quad) / (cols * rows), params.areaWeight);
          if (areaFactor <= bestScore) continue;
          const outline = outlineSupport(quad, support, cols, rows, params.borderSideCredit);
          if (outline * areaFactor <= bestScore) continue;
          const sides = sideEvidence(quad, support, lum, cb, cr, cols, rows, params);
          const score = outline * sides * areaFactor;
          if (score > bestScore) {
            bestScore = score;
            bestQuad = quad;
            bestOutline = outlineSupport(quad, support, cols, rows, 0.5);
          }
        }
      }
    }
  }
  if (!bestQuad || bestScore < params.minScore) return null;

  // Grid cells back to frame pixels (a cell's centre).
  const corners = bestQuad.map((v) => (v + 0.5) * step) as Corners;
  return { corners, confidence: Math.round(bestOutline * 1000) / 1000 };
}
