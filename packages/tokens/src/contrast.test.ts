import { describe, expect, it } from 'vitest';

import { DARK, DARK_STATUS, FOCUS, LINES, PALETTE, STATUS, type Hex } from './colors';
import {
  AA_NON_TEXT,
  AA_TEXT,
  contrastRatio,
  liftTowards,
  luminance,
  mix,
  mutedTextOn,
  parseHex,
  pickTextColor,
  toHex,
} from './contrast';
import { WALL_COLORS, WALL_TEXT_COLORS, WALL_THEMES } from './walls';

const round = (n: number) => Math.round(n * 100) / 100;

describe('contrast helpers', () => {
  it('matches the WCAG reference values', () => {
    expect(luminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(luminance('#000000')).toBe(0);
    expect(round(contrastRatio('#000000', '#FFFFFF'))).toBe(21);
    expect(round(contrastRatio('#777777', '#FFFFFF'))).toBe(4.48);
    expect(contrastRatio('#123456', '#123456')).toBe(1);
  });

  it('is symmetric', () => {
    expect(contrastRatio(PALETTE.payne, PALETTE.gesso)).toBe(
      contrastRatio(PALETTE.gesso, PALETTE.payne),
    );
  });

  it('round-trips hex and rejects malformed input', () => {
    expect(toHex(parseHex('#a1b2c3'))).toBe('#A1B2C3');
    expect(() => parseHex('#fff')).toThrow();
    expect(() => parseHex('red' as Hex)).toThrow();
  });

  it('mixes colours by opacity', () => {
    expect(mix('#000000', '#FFFFFF', 1)).toBe('#000000');
    expect(mix('#000000', '#FFFFFF', 0)).toBe('#FFFFFF');
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  });

  it('picks the higher-contrast text colour', () => {
    expect(pickTextColor('#FFFFFF', ['#000000', '#EEEEEE'])).toBe('#000000');
    expect(pickTextColor('#000000', ['#111111', '#FFFFFF'])).toBe('#FFFFFF');
    expect(() => pickTextColor('#000000', [])).toThrow();
  });

  it('fades text as far as AA allows, and no further', () => {
    const muted = mutedTextOn(PALETTE.gesso, PALETTE.payne);
    expect(contrastRatio(muted, PALETTE.gesso)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrastRatio(muted, PALETTE.gesso)).toBeLessThan(
      contrastRatio(PALETTE.payne, PALETTE.gesso),
    );
    expect(() => mutedTextOn(PALETTE.gesso, PALETTE.titanyum)).toThrow();
  });

  it('lifts a colour only as far as needed', () => {
    const lifted = liftTowards(STATUS.alizarin, PALETTE.titanyum, DARK.surface, AA_TEXT);
    expect(contrastRatio(lifted, DARK.surface)).toBeGreaterThanOrEqual(AA_TEXT);
    // Already passing: returned unchanged.
    expect(liftTowards(STATUS.alizarin, PALETTE.titanyum, PALETTE.payne, 1)).toBe(STATUS.alizarin);
    // Moving towards another dark colour can never pass on a dark surface.
    expect(() => liftTowards(STATUS.alizarin, DARK.surface, DARK.background, AA_TEXT)).toThrow();
  });
});

describe('field boundaries (WCAG 1.4.11)', () => {
  it.each([
    ['gesso', LINES.light.input, PALETTE.gesso],
    ['titanyum', LINES.light.input, PALETTE.titanyum],
    ['gece', LINES.dark.input, DARK.background],
    ['gece-yuzey', LINES.dark.input, DARK.surface],
    ['gece-paspartu', LINES.dark.input, DARK.passepartout],
  ] as const)('input border reaches 3:1 on %s', (_, border, surface) => {
    expect(contrastRatio(border, surface)).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });
});

describe('walls (DESIGN.md §2.3)', () => {
  const walls = Object.entries(WALL_COLORS);

  it.each(walls)('%s uses the higher-contrast label colour', (_, wall) => {
    const candidates = Object.values(WALL_TEXT_COLORS);
    expect(WALL_TEXT_COLORS[wall.label]).toBe(pickTextColor(wall.hex, candidates));
  });

  it.each(Object.entries(WALL_THEMES))('%s: label and secondary text pass AA', (_, theme) => {
    expect(contrastRatio(theme.text, theme.background)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrastRatio(theme.muted, theme.background)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(theme.muted).not.toBe(theme.text);
  });
});

describe('text on surfaces', () => {
  const light = { gesso: PALETTE.gesso, titanyum: PALETTE.titanyum };
  const lightText = {
    payne: PALETTE.payne,
    grafit: PALETTE.grafit,
    ...STATUS,
  };

  for (const [surfaceName, surface] of Object.entries(light)) {
    it.each(Object.entries(lightText))(`%s on ${surfaceName} passes AA`, (_, text) => {
      expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(AA_TEXT);
    });
  }

  it.each([
    ['titanyum on payne (primary button)', PALETTE.titanyum, PALETTE.payne],
    ['titanyum on alizarin (destructive button)', PALETTE.titanyum, STATUS.alizarin],
    ['titanyum on krom', PALETTE.titanyum, STATUS.krom],
    ['payne on kadmiyum (filled accent)', PALETTE.payne, PALETTE.kadmiyum],
    ['titanyum on prusya (home wall)', PALETTE.titanyum, PALETTE.prusya],
  ] as const)('%s passes AA', (_, text, bg) => {
    expect(contrastRatio(text, bg)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});

describe('dark theme (DESIGN.md §2.2)', () => {
  const surfaces = {
    background: DARK.background,
    surface: DARK.surface,
    passepartout: DARK.passepartout,
  };
  const texts = {
    text: DARK.text,
    textSecondary: DARK.textSecondary,
    accent: PALETTE.kadmiyum,
    ...Object.fromEntries(Object.entries(DARK_STATUS).map(([k, v]) => [`status ${k}`, v])),
  };

  for (const [surfaceName, surface] of Object.entries(surfaces)) {
    it.each(Object.entries(texts))(`%s on ${surfaceName} passes AA`, (_, text) => {
      expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(AA_TEXT);
    });
  }
});

describe('focus ring (DESIGN.md §9)', () => {
  const surfaces: Record<string, Hex> = {
    gesso: PALETTE.gesso,
    titanyum: PALETTE.titanyum,
    gece: DARK.background,
    'gece-yuzey': DARK.surface,
    ...Object.fromEntries(
      Object.entries(WALL_THEMES).map(([name, t]) => [`wall ${name}`, t.background]),
    ),
  };

  it.each(Object.entries(surfaces))('is visible at 3:1 on %s', (_, surface) => {
    const halo = pickTextColor(surface, [FOCUS.haloLight, FOCUS.haloDark]);
    const best = Math.max(contrastRatio(FOCUS.ring, surface), contrastRatio(halo, surface));
    expect(best).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });
});
