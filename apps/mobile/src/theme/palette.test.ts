import { AA_NON_TEXT, AA_TEXT, contrastRatio, type Hex } from '@tuval/tokens';
import { describe, expect, it } from 'vitest';

import { palettes, type Scheme } from './palette';

const SCHEMES: Scheme[] = ['light', 'dark'];

describe('palettes', () => {
  for (const scheme of SCHEMES) {
    const p = palettes[scheme];
    const surfaces = { paper: p.paper, wall: p.wall, passepartout: p.passepartout };

    for (const [surface, bg] of Object.entries(surfaces)) {
      for (const role of ['text', 'muted', 'success', 'danger', 'warning'] as const) {
        it(`${scheme}: ${role} on ${surface} passes AA`, () => {
          expect(contrastRatio(p[role] as Hex, bg as Hex)).toBeGreaterThanOrEqual(AA_TEXT);
        });
      }
    }

    it(`${scheme}: the primary button label reads on its fill`, () => {
      expect(contrastRatio(p.paper as Hex, p.text as Hex)).toBeGreaterThanOrEqual(AA_TEXT);
    });

    it(`${scheme}: text on the accent passes AA`, () => {
      expect(contrastRatio(p.onAccent as Hex, p.accent as Hex)).toBeGreaterThanOrEqual(AA_TEXT);
    });

    it(`${scheme}: field boundary reaches 3:1 on the paper`, () => {
      expect(contrastRatio(p.input as Hex, p.paper as Hex)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    });
  }

  it('both schemes name the same roles', () => {
    expect(Object.keys(palettes.dark).sort()).toEqual(Object.keys(palettes.light).sort());
  });
});
