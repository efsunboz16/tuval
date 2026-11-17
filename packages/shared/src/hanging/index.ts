/**
 * Hanging maths (DESIGN.md §5.2), shared by the web walls and the mobile app.
 * Pure functions on proportions: no pixels, so a layout computed once holds at
 * any wall width.
 */

/** Physical heights (cm) that map to the smallest and the full hanging size. */
const SMALL_CM = 15;
const LARGE_CM = 120;
export const MIN_PHYSICAL_SCALE = 0.6;
/** Works without a known size hang a little below full size, between small and large. */
export const UNKNOWN_PHYSICAL_SCALE = 0.85;

/**
 * How large a work hangs relative to the largest, from its real height: a 120 cm
 * canvas hangs at full size, a 15 cm drawing at 60 %. Logarithmic, so the step
 * from 15 to 30 cm counts as much as from 60 to 120 cm.
 */
export function physicalScale(heightCm: number | null | undefined): number {
  if (heightCm == null || !Number.isFinite(heightCm) || heightCm <= 0) {
    return UNKNOWN_PHYSICAL_SCALE;
  }
  const t = Math.log(heightCm / SMALL_CM) / Math.log(LARGE_CM / SMALL_CM);
  const clamped = Math.min(1, Math.max(0, t));
  return MIN_PHYSICAL_SCALE + (1 - MIN_PHYSICAL_SCALE) * clamped;
}

export interface SalonItem {
  /** width / height. */
  aspectRatio: number;
  /** From physicalScale(): 1 hangs at the full row height. */
  scale: number;
}

export interface SalonOptions {
  /** Wished-for row height as a fraction of the wall width (0.2 = a fifth). */
  targetRowHeight: number;
  /** Space between works as a fraction of the wall width (DESIGN.md: ~1.5 %). */
  gap: number;
}

export interface SalonRow {
  /** Item indexes in this row, in order. */
  items: number[];
  /** Each item's width as a fraction of the wall width, same order as `items`. */
  widths: number[];
  /** Row height (the full-scale height) as a fraction of the wall width. */
  height: number;
  /** False for a last row that was left at the target height instead of filling the width. */
  justified: boolean;
}

/** The salon gap (DESIGN.md §5.2). */
export const SALON_GAP = 0.015;

/**
 * Fewer works per row on narrow walls. `minWidth` is the wall width in rem from
 * which the step applies; the first step always applies.
 */
export const SALON_STEPS = [
  { name: 'sm', minWidth: 0, targetRowHeight: 0.55 },
  { name: 'md', minWidth: 40, targetRowHeight: 0.28 },
  { name: 'lg', minWidth: 64, targetRowHeight: 0.19 },
] as const;
export type SalonStep = (typeof SALON_STEPS)[number]['name'];

function rowHeight(items: SalonItem[], gap: number): number {
  const scaledRatio = items.reduce((sum, item) => sum + item.aspectRatio * item.scale, 0);
  return (1 - gap * (items.length - 1)) / scaledRatio;
}

/**
 * Justified rows that keep every work's proportions (DESIGN.md §5.2, Salon). Works
 * are added to a row until it would be lower than the target; the row then keeps
 * whichever of the two candidate heights is closer to the target, and is
 * stretched to fill the wall exactly. A smaller `scale` makes a work shorter than
 * its row; the wall centres it vertically. The last row is not stretched past
 * the target, so a lone work at the end is not blown up.
 */
export function salonRows(items: SalonItem[], options: SalonOptions): SalonRow[] {
  const { targetRowHeight: target, gap } = options;
  const rows: SalonRow[] = [];
  let start = 0;

  const close = (end: number, justified: boolean) => {
    const members = items.slice(start, end);
    const height = justified ? rowHeight(members, gap) : target;
    rows.push({
      items: members.map((_, i) => start + i),
      widths: members.map((item) => item.aspectRatio * item.scale * height),
      height,
      justified,
    });
    start = end;
  };

  while (start < items.length) {
    let end = start + 1;
    // Grow the row while it is still taller than the target.
    while (end < items.length && rowHeight(items.slice(start, end), gap) > target) end += 1;

    const height = rowHeight(items.slice(start, end), gap);
    if (height > target) {
      // Ran out of works before reaching the target: the last row.
      const fits = height <= target * 1.25;
      close(end, fits);
      break;
    }
    // One fewer may be closer to the target than this one.
    if (end - start > 1) {
      const fewer = rowHeight(items.slice(start, end - 1), gap);
      if (Math.abs(fewer - target) < Math.abs(height - target)) end -= 1;
    }
    close(end, true);
  }

  return rows;
}
