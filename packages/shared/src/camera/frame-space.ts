/**
 * Corners between the camera's spaces (ROADMAP 9.6a): the analysed frame (in the sensor's
 * own orientation), the upright picture (as the photo comes out), the screen (the
 * `contain` preview), and the photo's pixels (the server's suggestion).
 *
 * All points are flat [x0, y0, x1, y1, …] arrays, TL TR BR BL.
 */

export type FrameOrientation = 'up' | 'right' | 'down' | 'left';

export interface Upright {
  /** Normalized 0..1 in the upright picture. */
  points: number[];
  /** Width / height of the upright picture. */
  aspect: number;
}

/**
 * Frame pixels to the upright picture, undoing the frame's `orientation` (VisionCamera:
 * "the pixel data is rotated +90° relative to the desired orientation" for `right`).
 * The corner order is kept TL TR BR BL in the upright picture.
 */
export function toUpright(
  corners: readonly number[],
  width: number,
  height: number,
  orientation: FrameOrientation,
): Upright {
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = corners[2 * i] ?? 0;
    const y = corners[2 * i + 1] ?? 0;
    let u: number;
    let v: number;
    switch (orientation) {
      case 'right': // data turned clockwise: turn it back
        u = y / height;
        v = (width - x) / width;
        break;
      case 'left':
        u = (height - y) / height;
        v = x / width;
        break;
      case 'down':
        u = (width - x) / width;
        v = (height - y) / height;
        break;
      default:
        u = x / width;
        v = y / height;
    }
    out.push(u, v);
  }
  const sideways = orientation === 'right' || orientation === 'left';
  return { points: reorder(out), aspect: sideways ? height / width : width / height };
}

/**
 * The upright picture's points on screen: the preview fits the picture inside the view
 * (`contain`), turned by `uiRotation` degrees when the phone is held other than the
 * interface (the app is portrait; VisionCamera reports the rotation).
 */
export function toView(
  upright: Upright,
  viewWidth: number,
  viewHeight: number,
  uiRotation: number,
): number[] {
  const quarter = (((Math.round(uiRotation / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  const turned: number[] = [];
  for (let i = 0; i < 4; i++) {
    const u = upright.points[2 * i] ?? 0;
    const v = upright.points[2 * i + 1] ?? 0;
    const [a, b] =
      quarter === 0
        ? [u, v]
        : quarter === 1
          ? [1 - v, u]
          : quarter === 2
            ? [1 - u, 1 - v]
            : [v, 1 - u];
    turned.push(a, b);
  }
  const aspect = quarter % 2 === 1 ? 1 / upright.aspect : upright.aspect;
  const scale = Math.min(viewWidth / aspect, viewHeight);
  const w = aspect * scale;
  const h = scale;
  const left = (viewWidth - w) / 2;
  const top = (viewHeight - h) / 2;
  return turned.map((value, i) => (i % 2 === 0 ? left + value * w : top + value * h));
}

/**
 * The upright points in the photo's pixels, or null when the photo is not the picture the
 * frames showed (its sides the other way round): the server then finds the corners alone.
 */
export function toPhoto(
  upright: Upright,
  photoWidth: number,
  photoHeight: number,
): [[number, number], [number, number], [number, number], [number, number]] | null {
  const photoLandscape = photoWidth > photoHeight;
  const frameLandscape = upright.aspect > 1;
  if (photoLandscape !== frameLandscape) return null;
  const at = (i: number): [number, number] => [
    Math.round((upright.points[2 * i] ?? 0) * photoWidth * 10) / 10,
    Math.round((upright.points[2 * i + 1] ?? 0) * photoHeight * 10) / 10,
  ];
  return [at(0), at(1), at(2), at(3)];
}

/**
 * Like `toPhoto`, for a photo that may not be the picture the frames showed (the browser,
 * ROADMAP 12.2: `takePhoto` can come out at another aspect than the video): null unless
 * the photo has the frames' shape within `tolerance`, so a corner is never moved off.
 */
export function toMatchingPhoto(
  upright: Upright,
  photoWidth: number,
  photoHeight: number,
  tolerance = 0.03,
): ReturnType<typeof toPhoto> {
  const aspect = photoWidth / photoHeight;
  if (Math.abs(aspect - upright.aspect) / upright.aspect > tolerance) return null;
  return toPhoto(upright, photoWidth, photoHeight);
}

/** Any four points as TL TR BR BL: by angle round the centre, TL nearest the origin. */
function reorder(points: number[]): number[] {
  const cx = ((points[0] ?? 0) + (points[2] ?? 0) + (points[4] ?? 0) + (points[6] ?? 0)) / 4;
  const cy = ((points[1] ?? 0) + (points[3] ?? 0) + (points[5] ?? 0) + (points[7] ?? 0)) / 4;
  const order = [0, 1, 2, 3].sort(
    (i, j) =>
      Math.atan2((points[2 * i + 1] ?? 0) - cy, (points[2 * i] ?? 0) - cx) -
      Math.atan2((points[2 * j + 1] ?? 0) - cy, (points[2 * j] ?? 0) - cx),
  );
  let start = 0;
  let least = Infinity;
  order.forEach((k, i) => {
    const s = (points[2 * k] ?? 0) + (points[2 * k + 1] ?? 0);
    if (s < least) {
      least = s;
      start = i;
    }
  });
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const k = order[(start + i) % 4] ?? 0;
    out.push(points[2 * k] ?? 0, points[2 * k + 1] ?? 0);
  }
  return out;
}
