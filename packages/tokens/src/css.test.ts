import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { THEME_CSS_FILE, renderThemeCss } from './css';
import { TYPE_ROLES } from './typography';
import { WALL_COLORS } from './walls';

const css = renderThemeCss();
/** The `@theme` block alone; the rules after it (walls) reuse variable names on purpose. */
const theme = /@theme static \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';

describe('theme.css', () => {
  it('is up to date with the TS tokens (run `pnpm --filter @tuval/tokens generate`)', () => {
    const path = fileURLToPath(new URL(`../${THEME_CSS_FILE}`, import.meta.url));
    const onDisk = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk).toBe(css);
  });

  it('has a single static Tailwind theme block', () => {
    expect(css.match(/@theme static \{/g)).toHaveLength(1);
    expect(css.trimEnd().endsWith('}')).toBe(true);
  });

  it('declares each theme variable once', () => {
    const names = [...theme.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
  });

  it('has one type-* utility per role, using only declared variables', () => {
    const utilities = [...css.matchAll(/^@utility type-([\w-]+) \{/gm)].map((m) => m[1]);
    expect(utilities).toEqual(Object.keys(TYPE_ROLES));

    const declared = new Set([...theme.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]));
    const used = [...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]);
    // --font-schibsted and friends come from next/font and carry a fallback.
    expect(used.filter((name) => !declared.has(name))).toEqual([]);
  });

  it('gives each role its extras', () => {
    const rule = (role: string) => new RegExp(`@utility type-${role} \\{[^}]*\\}`).exec(css)?.[0];
    expect(rule('artwork-title')).toContain('font-style: italic;');
    expect(rule('artwork-title')).toContain('var(--font-serif)');
    expect(rule('date')).toContain('font-variant-numeric: tabular-nums;');
    expect(rule('headline')).toContain("font-variation-settings: 'opsz' 72;");
    expect(rule('meta')).toContain('var(--font-mono)');
    expect(rule('poster')).toContain('letter-spacing: var(--text-poster--letter-spacing);');
    expect(rule('body')).not.toContain('letter-spacing');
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

  it('gives every wall a page rule and a section rule using its own colours', () => {
    for (const wall of Object.keys(WALL_COLORS)) {
      const selector = `:root:has([data-page-wall='${wall}']),\n[data-wall='${wall}'] {`;
      const start = css.indexOf(selector);
      expect(start).toBeGreaterThan(-1);
      const rule = css.slice(start, css.indexOf('}', start));
      expect(rule).toContain(`--wall: var(--color-wall-${wall});`);
      expect(rule).toContain(`--wall-text: var(--color-wall-${wall}-text);`);
      expect(rule).toContain(`--wall-muted: var(--color-wall-${wall}-muted);`);
    }
  });

  it('keeps wall and status okr apart', () => {
    expect(css).toMatch(/--color-okr: #835B0F;/);
    expect(css).toMatch(/--color-wall-okr: #C9A867;/);
  });
});
