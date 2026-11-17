import { describe, expect, it } from 'vitest';

import {
  MIN_PHYSICAL_SCALE,
  SALON_GAP,
  SALON_STEPS,
  UNKNOWN_PHYSICAL_SCALE,
  physicalScale,
  salonRows,
  type SalonItem,
} from '.';

const filled = (widths: number[]) =>
  widths.reduce((sum, w) => sum + w, 0) + SALON_GAP * (widths.length - 1);

describe('physicalScale', () => {
  it('hangs small works smaller and large ones at full size', () => {
    expect(physicalScale(15)).toBeCloseTo(MIN_PHYSICAL_SCALE);
    expect(physicalScale(120)).toBe(1);
    expect(physicalScale(42)).toBeGreaterThan(physicalScale(21));
    expect(physicalScale(42)).toBeLessThan(1);
  });

  it('clamps outside the range', () => {
    expect(physicalScale(3)).toBe(MIN_PHYSICAL_SCALE);
    expect(physicalScale(400)).toBe(1);
  });

  it('uses a middle size when the height is unknown or nonsense', () => {
    for (const value of [null, undefined, 0, -5, Number.NaN]) {
      expect(physicalScale(value)).toBe(UNKNOWN_PHYSICAL_SCALE);
    }
  });
});

describe('salonRows', () => {
  const mixed: SalonItem[] = [
    { aspectRatio: 0.75, scale: 1 },
    { aspectRatio: 1.5, scale: 0.8 },
    { aspectRatio: 1, scale: 0.6 },
    { aspectRatio: 0.66, scale: 0.9 },
    { aspectRatio: 4, scale: 1 },
    { aspectRatio: 1.33, scale: 0.7 },
    { aspectRatio: 0.8, scale: 1 },
    { aspectRatio: 1.2, scale: 0.85 },
    { aspectRatio: 0.7, scale: 0.75 },
  ];

  it('keeps every work once and in order', () => {
    for (const step of SALON_STEPS) {
      const rows = salonRows(mixed, { targetRowHeight: step.targetRowHeight, gap: SALON_GAP });
      expect(rows.flatMap((row) => row.items)).toEqual(mixed.map((_, i) => i));
    }
  });

  it('fills the wall width exactly on justified rows and never overflows', () => {
    for (const step of SALON_STEPS) {
      const rows = salonRows(mixed, { targetRowHeight: step.targetRowHeight, gap: SALON_GAP });
      for (const row of rows) {
        if (row.justified) expect(filled(row.widths)).toBeCloseTo(1, 9);
        else expect(filled(row.widths)).toBeLessThan(1);
      }
    }
  });

  it('keeps proportions: width = aspect ratio × scale × row height', () => {
    const rows = salonRows(mixed, { targetRowHeight: 0.2, gap: SALON_GAP });
    for (const row of rows) {
      row.items.forEach((index, i) => {
        const item = mixed[index];
        if (!item) throw new Error('missing item');
        expect(row.widths[i]).toBeCloseTo(item.aspectRatio * item.scale * row.height, 12);
      });
    }
  });

  it('puts fewer works in a row on narrow walls', () => {
    const many = Array.from({ length: 24 }, (_, i) => ({
      aspectRatio: 0.7 + (i % 5) * 0.2,
      scale: 1,
    }));
    const perRow = (target: number) => {
      const rows = salonRows(many, { targetRowHeight: target, gap: SALON_GAP });
      return many.length / rows.length;
    };
    const [sm, md, lg] = SALON_STEPS.map((step) => perRow(step.targetRowHeight));
    expect(sm).toBeLessThan(md ?? 0);
    expect(md).toBeLessThan(lg ?? 0);
    expect(sm).toBeGreaterThanOrEqual(1.5);
    expect(sm).toBeLessThanOrEqual(3);
  });

  it('does not blow up a lone last work', () => {
    const rows = salonRows(
      [
        { aspectRatio: 1, scale: 1 },
        { aspectRatio: 1, scale: 1 },
        { aspectRatio: 1, scale: 1 },
        { aspectRatio: 1, scale: 1 },
        { aspectRatio: 1, scale: 1 },
        { aspectRatio: 0.75, scale: 1 },
      ],
      { targetRowHeight: 0.19, gap: SALON_GAP },
    );
    const last = rows.at(-1);
    expect(last?.items).toEqual([5]);
    expect(last?.justified).toBe(false);
    expect(last?.height).toBe(0.19);
  });

  it('lets a panorama lower than the target fill the wall on its own', () => {
    const rows = salonRows([{ aspectRatio: 8, scale: 1 }], {
      targetRowHeight: 0.19,
      gap: SALON_GAP,
    });
    expect(rows).toEqual([{ items: [0], widths: [1], height: 0.125, justified: true }]);
  });

  it('returns no rows for no works', () => {
    expect(salonRows([], { targetRowHeight: 0.2, gap: SALON_GAP })).toEqual([]);
  });
});
