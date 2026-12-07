// v0 digitization (DIGITIZATION.md §7): the artist drags four corners onto the work and the
// photo is warped so that quad becomes an upright rectangle. Pure maths, tested in Node.

export interface Point {
  x: number;
  y: number;
}

/** Corners clockwise from the top left: top left, top right, bottom right, bottom left. */
export type Quad = readonly [Point, Point, Point, Point];

/** A 3×3 matrix, row-major (Skia's `Matrix` order). */
export type Matrix3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The corners of a w×h image moved in by `inset` (a share of each side). */
export function defaultQuad(width: number, height: number, inset = 0): Quad {
  const dx = width * inset;
  const dy = height * inset;
  return [
    { x: dx, y: dy },
    { x: width - dx, y: dy },
    { x: width - dx, y: height - dy },
    { x: dx, y: height - dy },
  ];
}

/** The rectangle a quad becomes: its longer opposite sides, scaled so the long edge fits. */
export function outputSize(quad: Quad, maxEdge: number): { width: number; height: number } {
  const [tl, tr, br, bl] = quad;
  const width = Math.max(distance(tl, tr), distance(bl, br));
  const height = Math.max(distance(tl, bl), distance(tr, br));
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Turns the result a quarter clockwise per step. Rotating the output is the same warp with
 * the corners relabelled: after a clockwise turn the old bottom left is the new top left.
 */
export function rotateQuad(quad: Quad, quarterTurns: number): Quad {
  const steps = ((quarterTurns % 4) + 4) % 4;
  let [a, b, c, d] = quad;
  for (let i = 0; i < steps; i++) [a, b, c, d] = [d, a, b, c];
  return [a, b, c, d];
}

/** A quad the warp can use: no three corners in a line and no crossed sides. */
export function isConvex(quad: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const c = quad[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const current = Math.sign(cross);
    if (sign !== 0 && current !== sign) return false;
    sign = current;
  }
  return true;
}

/** Solves A·x = b in place by Gaussian elimination with partial pivoting. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row;
    }
    if (Math.abs(a[pivot]![col]!) < 1e-12) return null;
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    [b[col], b[pivot]] = [b[pivot]!, b[col]!];
    for (let row = col + 1; row < n; row++) {
      const factor = a[row]![col]! / a[col]![col]!;
      for (let k = col; k < n; k++) a[row]![k]! -= factor * a[col]![k]!;
      b[row]! -= factor * b[col]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row]!;
    for (let k = row + 1; k < n; k++) sum -= a[row]![k]! * x[k]!;
    x[row] = sum / a[row]![row]!;
  }
  return x;
}

/** The perspective transform taking each `from` corner to the matching `to` corner. */
export function homography(from: Quad, to: Quad): Matrix3 | null {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]!;
    const { x: u, y: v } = to[i]!;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(a, b);
  if (!h) return null;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return [h0, h1, h2, h3, h4, h5, h6, h7, 1];
}

export function applyHomography(m: Matrix3, p: Point): Point {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w };
}

/** The warp from the photo onto the upright output, and the output's size. */
export function warpOf(
  quad: Quad,
  quarterTurns: number,
  maxEdge: number,
): { matrix: Matrix3; width: number; height: number } | null {
  if (!isConvex(quad)) return null;
  const turned = rotateQuad(quad, quarterTurns);
  const { width, height } = outputSize(turned, maxEdge);
  const matrix = homography(turned, defaultQuad(width, height));
  return matrix ? { matrix, width, height } : null;
}

/** Where a w×h image sits when shown whole ("contain") in a box, and its scale. */
export function fitInto(
  image: { width: number; height: number },
  box: { width: number; height: number },
): { x: number; y: number; width: number; height: number; scale: number } {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height, scale };
}

/** Moves a quad between the photo's pixels and the screen (`toScreen` false goes back). */
export function mapQuad(
  quad: Quad,
  fit: { x: number; y: number; scale: number },
  toScreen: boolean,
): Quad {
  const map = (p: Point): Point =>
    toScreen
      ? { x: fit.x + p.x * fit.scale, y: fit.y + p.y * fit.scale }
      : { x: (p.x - fit.x) / fit.scale, y: (p.y - fit.y) / fit.scale };
  return [map(quad[0]), map(quad[1]), map(quad[2]), map(quad[3])];
}

/**
 * A homography as a CSS `matrix3d()` (ROADMAP 12.3: the web's "before" picture), for an
 * element whose `transform-origin` is its top left. CSS lists the 4×4 matrix column by
 * column; the third row and column leave z alone.
 */
export function cssMatrix3d(m: Matrix3): string {
  const [a, b, c, d, e, f, g, h, i] = m;
  return `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].join(',')})`;
}

/** One corner of `quad` moved to `to`, kept inside a w×h image. */
export function moveCorner(
  quad: Quad,
  index: number,
  to: Point,
  image: { width: number; height: number },
): Quad {
  const point = {
    x: Math.min(image.width, Math.max(0, to.x)),
    y: Math.min(image.height, Math.max(0, to.y)),
  };
  const next = [quad[0], quad[1], quad[2], quad[3]] as [Point, Point, Point, Point];
  next[index] = point;
  return next;
}

/**
 * The step an arrow key moves a corner by (ROADMAP 12.3), in the image's pixels: about two
 * screen pixels, ten times that with Shift. Null for any other key.
 */
export function arrowStep(
  key: string,
  shift: boolean,
  screenScale: number,
): { dx: number; dy: number } | null {
  const size = (shift ? 20 : 2) / screenScale;
  switch (key) {
    case 'ArrowLeft':
      return { dx: -size, dy: 0 };
    case 'ArrowRight':
      return { dx: size, dy: 0 };
    case 'ArrowUp':
      return { dx: 0, dy: -size };
    case 'ArrowDown':
      return { dx: 0, dy: size };
    default:
      return null;
  }
}
