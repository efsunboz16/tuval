import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { THEME_CSS_FILE, renderThemeCss } from './css';
import { TYPE_ROLES } from './typography';
import { WALL_COLORS } from './walls';

const css = renderThemeCss();

describe('theme.css', () => {
  it('is up to date with the TS tokens (run `pnpm --filter @tuval/tokens generate`)', () => {
    const path = fileURLToPath(new URL(`../${THEME_CSS_FILE}`, import.meta.url));
    const onDisk = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk).toBe(css);
  });

  it('is a single static Tailwind theme block', () => {
    expect(css.match(/@theme static \{/g)).toHaveLength(1);
    expect(css.trimEnd().endsWith('}')).toBe(true);
  });

  it('declares each variable once', () => {
    const names = [...css.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
  });

  it('emits every wall with text and secondary colours', () => {
    for (const wall of Object.keys(WALL_COLORS)) {
      expect(css).toContain(`--color-wall-${wall}:`);
      expect(css).toContain(`--color-wall-${wall}-text:`);
      expect(css).toContain(`--color-wall-${wall}-muted:`);
    }
  });

  it('emits every type role as a Tailwind text utility', () => {
    for (const role of Object.keys(TYPE_ROLES)) {
      expect(css).toContain(`--text-${role}:`);
      expect(css).toContain(`--text-${role}--line-height:`);
    }
  });

  it('keeps wall and status okr apart', () => {
    expect(css).toMatch(/--color-okr: #835B0F;/);
    expect(css).toMatch(/--color-wall-okr: #C9A867;/);
  });
});
