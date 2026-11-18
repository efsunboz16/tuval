import { DARK, DARK_STATUS, FOCUS, LINES, PALETTE, STATUS } from './colors';
import { LAYOUT, RADIUS } from './layout';
import { DURATION, EASING, SPRING, cubicBezier, springEasing } from './motion';
import { FONT_FAMILIES, TYPE_ROLES, type TypeRole } from './typography';
import { WALL_THEMES } from './walls';

/** File the web app imports; regenerate with `pnpm --filter @tuval/tokens generate`. */
export const THEME_CSS_FILE = 'theme.css';

type Declarations = [name: string, value: string | number][];

function colorDeclarations(): Declarations {
  return [
    ...Object.entries(PALETTE).map(([k, v]): [string, string] => [`--color-${k}`, v]),
    ...Object.entries(STATUS).map(([k, v]): [string, string] => [`--color-${k}`, v]),
    ['--color-gece', DARK.background],
    ['--color-gece-yuzey', DARK.surface],
    ['--color-gece-ikincil', DARK.textSecondary],
    ['--color-gece-paspartu', DARK.passepartout],
    ...Object.entries(DARK_STATUS).map(([k, v]): [string, string] => [`--color-${k}-gece`, v]),
    ['--color-kenarlik', LINES.light.border],
    ['--color-kenarlik-gece', LINES.dark.border],
    ['--color-girdi', LINES.light.input],
    ['--color-girdi-gece', LINES.dark.input],
    ['--color-cetvel-gece', LINES.dark.cetvel],
    ...Object.entries(WALL_THEMES).flatMap(([name, wall]): Declarations => [
      [`--color-wall-${name}`, wall.background],
      [`--color-wall-${name}-text`, wall.text],
      [`--color-wall-${name}-muted`, wall.muted],
    ]),
  ];
}

function typeDeclarations(): Declarations {
  const fonts = Object.entries(FONT_FAMILIES).map(([k, v]): [string, string] => [
    `--font-${k}`,
    v.web,
  ]);
  const roles = Object.entries(TYPE_ROLES).flatMap(([name, r]: [string, TypeRole]) => {
    const out: Declarations = [
      [`--text-${name}`, r.fluid ?? `${r.size}px`],
      [`--text-${name}--line-height`, r.lineHeight],
      [`--text-${name}--font-weight`, r.weight],
    ];
    if (r.letterSpacing !== undefined) {
      out.push([`--text-${name}--letter-spacing`, `${r.letterSpacing}em`]);
    }
    return out;
  });
  return [...fonts, ...roles];
}

function layoutDeclarations(): Declarations {
  return [
    ...Object.entries(RADIUS).map(([k, v]): [string, string] => [`--radius-${k}`, `${v}px`]),
    ['--container-page', `${LAYOUT.maxWidth}px`],
    ['--page-margin', LAYOUT.pageMargin],
    ['--gutter', `${LAYOUT.gutter}px`],
    ['--gutter-mobile', `${LAYOUT.gutterMobile}px`],
    ['--focus-width', `${FOCUS.width}px`],
    ['--focus-offset', `${FOCUS.offset}px`],
  ];
}

function motionDeclarations(): Declarations {
  return [
    ...Object.keys(EASING).map((k): [string, string] => [
      `--ease-${k}`,
      cubicBezier(k as keyof typeof EASING),
    ]),
    ...Object.entries(DURATION).map(([k, v]): [string, string] => [`--duration-${k}`, `${v}ms`]),
    // Springs as CSS: the curve and the time it takes to settle (`--ease-hang`, `--duration-hang`).
    ...Object.entries(SPRING).flatMap(([k, spring]): Declarations => {
      const { easing, durationMs } = springEasing(spring);
      return [
        [`--ease-${k}`, easing],
        [`--duration-${k}`, `${durationMs}ms`],
      ];
    }),
  ];
}

/**
 * One `type-{role}` utility per role: family, size, line height, weight and the
 * role's extras in a single class (DESIGN.md §3.2).
 */
function typeUtilities(): string {
  return Object.entries(TYPE_ROLES)
    .map(([name, r]: [string, TypeRole]) => {
      const lines = [
        `font-family: var(--font-${r.family});`,
        `font-size: var(--text-${name});`,
        `line-height: var(--text-${name}--line-height);`,
        `font-weight: var(--text-${name}--font-weight);`,
      ];
      if (r.letterSpacing !== undefined) {
        lines.push(`letter-spacing: var(--text-${name}--letter-spacing);`);
      }
      if (r.italic) lines.push('font-style: italic;');
      if (r.tabularNums) lines.push('font-variant-numeric: tabular-nums;');
      if (r.opticalSize !== undefined) {
        lines.push(`font-variation-settings: 'opsz' ${r.opticalSize};`);
      }
      return [`@utility type-${name} {`, ...lines.map((l) => `  ${l}`), '}'].join('\n');
    })
    .join('\n\n');
}

/**
 * Wall surfaces (DESIGN.md §1, §2.3). Each wall sets `--wall`, `--wall-text` and
 * `--wall-muted` in two places:
 * - on the whole document when the page declares itself a room
 *   (`data-page-wall`), so the page ground and the header follow the wall;
 * - on any element marked `data-wall`, for a wall that is one section of a page.
 * The web app maps these onto its semantic colours.
 */
function wallSurfaceRules(): string {
  return Object.keys(WALL_THEMES)
    .map((name) =>
      [
        `:root:has([data-page-wall='${name}']),`,
        `[data-wall='${name}'] {`,
        `  --wall: var(--color-wall-${name});`,
        `  --wall-text: var(--color-wall-${name}-text);`,
        `  --wall-muted: var(--color-wall-${name}-muted);`,
        '}',
      ].join('\n'),
    )
    .join('\n\n');
}

function block(title: string, declarations: Declarations): string {
  const lines = declarations.map(([name, value]) => `  ${name}: ${value};`);
  return [`  /* ${title} */`, ...lines].join('\n');
}

/**
 * Tailwind v4 theme built from the tokens. `static` keeps every variable in the
 * output even when no utility uses it, because components also read them with
 * `var()` (wall themes, motion).
 */
export function renderThemeCss(): string {
  const body = [
    block('Colours (DESIGN.md §2)', colorDeclarations()),
    block('Type (DESIGN.md §3)', typeDeclarations()),
    block('Layout (DESIGN.md §5.1, §9)', layoutDeclarations()),
    block('Motion (DESIGN.md §7.1)', motionDeclarations()),
  ].join('\n\n');

  return [
    '/* Generated from packages/tokens/src by `pnpm --filter @tuval/tokens generate`. Do not edit. */',
    '@theme static {',
    body,
    '}',
    '',
    '/* Typography helpers (DESIGN.md §3.2): `type-h1`, `type-artwork-title`, ... */',
    typeUtilities(),
    '',
    '/* Wall surfaces (DESIGN.md §2.3): `data-page-wall` paints the page, `data-wall` one section. */',
    wallSurfaceRules(),
    '',
  ].join('\n');
}
