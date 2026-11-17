import type { Wall } from '@tuval/shared';
import {
  contrastRatio,
  cubicBezier,
  DARK,
  DARK_STATUS,
  DURATION,
  EASING,
  LAYOUT,
  LINES,
  PALETTE,
  RADIUS,
  SPACING,
  SPRING,
  STATUS,
  TYPE_ROLES,
  TYPE_SCALE,
  WALL_THEMES,
  type TypeRoleName,
} from '@tuval/tokens';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';
import type messages from '@/messages/tr.json';

// Design tokens (ROADMAP 3.7). Values come from @tuval/tokens; every swatch is
// painted with its CSS variable, so what shows is what the app really uses.

export const TOKEN_SECTIONS = [
  'renkler',
  'duvarlar',
  'tipografi',
  'turkce',
  'olcu',
  'hareket',
  'odak',
] as const;
type TokenSection = (typeof TOKEN_SECTIONS)[number];

type ColorToken = keyof (typeof messages)['designPage']['tokens']['colorUsage'];

interface Swatch {
  token: ColorToken;
  /** CSS variable the app paints with. */
  cssVar: string;
  value: string;
}

const swatch = (token: ColorToken, value: string, cssVar = `--color-${token}`): Swatch => ({
  token,
  cssVar,
  value,
});

const COLOR_GROUPS: { key: 'base' | 'status' | 'lines' | 'dark'; swatches: Swatch[] }[] = [
  {
    key: 'base',
    swatches: (Object.entries(PALETTE) as [ColorToken, string][]).map(([name, hex]) =>
      swatch(name, hex),
    ),
  },
  {
    key: 'status',
    swatches: (Object.entries(STATUS) as [ColorToken, string][]).map(([name, hex]) =>
      swatch(name, hex),
    ),
  },
  {
    key: 'lines',
    swatches: [
      swatch('kenarlik', LINES.light.border),
      swatch('girdi', LINES.light.input),
      swatch('cetvel', LINES.light.cetvel, '--color-payne'),
    ],
  },
  {
    key: 'dark',
    swatches: [
      swatch('gece', DARK.background),
      swatch('gece-yuzey', DARK.surface),
      swatch('gece-ikincil', DARK.textSecondary),
      swatch('gece-paspartu', DARK.passepartout),
      swatch('krom-gece', DARK_STATUS.krom),
      swatch('alizarin-gece', DARK_STATUS.alizarin),
      swatch('okr-gece', DARK_STATUS.okr),
      swatch('kenarlik-gece', LINES.dark.border),
      swatch('girdi-gece', LINES.dark.input),
      swatch('cetvel-gece', LINES.dark.cetvel),
    ],
  },
];

/** Written out in full so Tailwind finds every class (it cannot see `type-${name}`). */
const ROLE_CLASSES = {
  poster: 'type-poster',
  display: 'type-display',
  h1: 'type-h1',
  h2: 'type-h2',
  h3: 'type-h3',
  title: 'type-title',
  headline: 'type-headline',
  body: 'type-body',
  label: 'type-label',
  prose: 'type-prose',
  'artwork-title': 'type-artwork-title',
  'label-info': 'type-label-info',
  date: 'type-date',
  small: 'type-small',
  meta: 'type-meta',
} as const satisfies Record<TypeRoleName, string>;

const ROLE_NAMES = Object.keys(TYPE_ROLES) as TypeRoleName[];

/** The weights each family is loaded with (app/fonts.ts). */
const SANS_WEIGHTS = [400, 500, 600, 700, 800, 900] as const;
const SERIF_WEIGHTS = [400, 500, 600, 700] as const;
const MONO_WEIGHTS = [400, 500] as const;

function Section({
  id,
  title,
  children,
}: {
  id: TokenSection;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="grid scroll-mt-24 gap-6 border-t border-cetvel pt-4">
      <h2 className="type-h3">{title}</h2>
      {children}
    </section>
  );
}

function Meta({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('type-meta text-muted-foreground', className)}>{children}</span>;
}

export async function TokenShowcase() {
  const t = await getTranslations('designPage.tokens');
  const format = await getFormatter();
  const ratio = (value: number) => format.number(value, { maximumFractionDigits: 2 });

  return (
    <div data-slot="token-showcase" className="grid gap-12">
      <Section id="renkler" title={t('sections.renkler')}>
        {COLOR_GROUPS.map(({ key, swatches }) => (
          <div key={key} className="grid gap-4">
            <h3 className="type-title">{t(`colorGroups.${key}`)}</h3>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-4 gap-y-6">
              {swatches.map(({ token, cssVar, value }) => (
                <li
                  key={token}
                  data-slot="swatch"
                  data-token={token}
                  className="grid content-start gap-2"
                >
                  <div
                    data-slot="swatch-chip"
                    className="h-16 rounded-control border border-border"
                    style={
                      key === 'dark'
                        ? {
                            // Dark-theme colours (some translucent) shown on the dark ground.
                            backgroundColor: 'var(--color-gece)',
                            backgroundImage: `linear-gradient(var(${cssVar}), var(${cssVar}))`,
                          }
                        : { backgroundColor: `var(${cssVar})` }
                    }
                  />
                  <span className="type-label">{token}</span>
                  <Meta>{value}</Meta>
                  <span className="type-small text-muted-foreground">
                    {t(`colorUsage.${token}`)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section id="duvarlar" title={t('sections.duvarlar')}>
        <p className="max-w-prose text-muted-foreground">{t('wallIntro')}</p>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
          {(Object.entries(WALL_THEMES) as [Wall, (typeof WALL_THEMES)[Wall]][]).map(
            ([wall, theme]) => (
              <li key={wall} data-wall={wall} data-slot="wall-swatch" className="grid gap-4 p-5">
                <span className="type-label">{wall}</span>
                <div className="grid gap-0.5">
                  <span className="type-label">{t('wallSample.artist')}</span>
                  <cite className="type-artwork-title">{t('wallSample.title')}</cite>
                  <span className="type-label-info text-muted-foreground">
                    {t('wallSample.info')}
                  </span>
                </div>
                <Meta className="grid">
                  <span>
                    {t('wallValues', {
                      wall: theme.background,
                      text: theme.text,
                      muted: theme.muted,
                    })}
                  </span>
                  <span>
                    {t('wallContrast', {
                      text: ratio(contrastRatio(theme.background, theme.text)),
                      muted: ratio(contrastRatio(theme.background, theme.muted)),
                    })}
                  </span>
                </Meta>
              </li>
            ),
          )}
        </ul>
      </Section>

      <Section id="tipografi" title={t('sections.tipografi')}>
        <p className="type-meta text-muted-foreground">
          {t('scale', { values: TYPE_SCALE.join(' · ') })}
        </p>
        <ul className="grid gap-8">
          {ROLE_NAMES.map((name) => {
            const role: (typeof TYPE_ROLES)[TypeRoleName] = TYPE_ROLES[name];
            const size = 'fluid' in role ? role.fluid : `${role.size}px`;
            return (
              <li key={name} data-slot="type-role" data-role={name} className="grid min-w-0 gap-1">
                <Meta>
                  {t('roleSpec', {
                    role: ROLE_CLASSES[name],
                    size,
                    lineHeight: role.lineHeight,
                    weight: role.weight,
                  })}
                </Meta>
                <p
                  className={cn(
                    ROLE_CLASSES[name],
                    'break-words',
                    name === 'prose' && 'max-w-prose',
                  )}
                >
                  {t(`typeSamples.${name}`)}
                </p>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section id="turkce" title={t('sections.turkce')}>
        <p className="max-w-prose text-muted-foreground">{t('turkishIntro')}</p>
        <ul className="grid gap-3" data-slot="turkish-lines">
          {SANS_WEIGHTS.map((weight) => (
            <TurkishLine
              key={`sans-${weight}`}
              family="sans"
              weight={weight}
              label={t('fonts.sans', { weight })}
              sample={t('turkishSample')}
            />
          ))}
          {SERIF_WEIGHTS.map((weight) => (
            <TurkishLine
              key={`serif-${weight}`}
              family="serif"
              weight={weight}
              label={t('fonts.serif', { weight })}
              sample={t('turkishSample')}
            />
          ))}
          {SERIF_WEIGHTS.map((weight) => (
            <TurkishLine
              key={`serif-italic-${weight}`}
              family="serif"
              italic
              weight={weight}
              label={t('fonts.serifItalic', { weight })}
              sample={t('turkishSample')}
            />
          ))}
          {MONO_WEIGHTS.map((weight) => (
            <TurkishLine
              key={`mono-${weight}`}
              family="mono"
              weight={weight}
              label={t('fonts.mono', { weight })}
              sample={t('turkishSample')}
            />
          ))}
        </ul>
      </Section>

      <Section id="olcu" title={t('sections.olcu')}>
        <div className="grid gap-4">
          <h3 className="type-title">{t('spacing')}</h3>
          <ul className="grid gap-2">
            {SPACING.map((step) => (
              <li key={step} className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-4">
                <Meta>{step}</Meta>
                <span className="h-3 bg-foreground" style={{ width: `${step}px` }} />
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-4">
          <h3 className="type-title">{t('radius')}</h3>
          <ul className="flex flex-wrap gap-6">
            {(Object.entries(RADIUS) as [keyof typeof RADIUS, number][]).map(([name, px]) => (
              <li key={name} className="grid w-40 content-start gap-2">
                <span
                  className="block h-16 border border-foreground bg-muted"
                  style={{ borderRadius: `var(--radius-${name})` }}
                />
                <span className="type-label">{name}</span>
                <Meta>{px} px</Meta>
                <span className="type-small text-muted-foreground">{t(`radiusUsage.${name}`)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-4">
          <h3 className="type-title">{t('layout')}</h3>
          <dl className="grid max-w-xl grid-cols-[minmax(0,1fr)_auto] gap-x-6">
            {(Object.entries(LAYOUT) as [keyof typeof LAYOUT, string | number][]).map(
              ([name, value]) => (
                <div
                  key={name}
                  className="col-span-2 grid grid-cols-subgrid border-t border-border py-2"
                >
                  <dt className="type-label">{t(`layoutItems.${name}`)}</dt>
                  <dd>
                    <Meta>{typeof value === 'number' ? `${value}` : value}</Meta>
                  </dd>
                </div>
              ),
            )}
          </dl>
        </div>
      </Section>

      <Section id="hareket" title={t('sections.hareket')}>
        <p className="max-w-prose text-muted-foreground">{t('motionIntro')}</p>
        <dl className="grid max-w-3xl">
          {(Object.entries(DURATION) as [keyof typeof DURATION, number][]).map(([name, ms]) => (
            <MotionRow key={name} name={name} value={`${ms} ms`} usage={t(`motion.${name}`)} />
          ))}
          {(Object.keys(EASING) as (keyof typeof EASING)[]).map((name) => (
            <MotionRow
              key={name}
              name={`ease.${name}`}
              value={cubicBezier(name)}
              usage={t(`motion.ease-${name}`)}
            />
          ))}
          <MotionRow name="hang" value={t('springValue', SPRING.hang)} usage={t('motion.hang')} />
        </dl>
      </Section>

      <Section id="odak" title={t('sections.odak')}>
        <p className="max-w-prose text-muted-foreground">{t('focusIntro')}</p>
        <ul className="flex flex-wrap gap-4">
          {([undefined, 'gesso', 'prusya'] as const).map((wall) => (
            <li key={wall ?? 'kagit'} data-wall={wall} className="grid gap-4 bg-background p-6">
              <span className="type-small text-muted-foreground">
                {t(`focusSurfaces.${wall ?? 'kagit'}`)}
              </span>
              {/* A static picture of the indicator, not a control. */}
              <span className="focus-ring w-fit rounded-control bg-primary px-4 py-2 type-label text-primary-foreground">
                {t('focusSample')}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

const FAMILY_CLASS = { sans: 'font-sans', serif: 'font-serif', mono: 'font-mono' } as const;

function TurkishLine({
  family,
  weight,
  italic = false,
  label,
  sample,
}: {
  family: keyof typeof FAMILY_CLASS;
  weight: number;
  italic?: boolean;
  label: string;
  sample: string;
}) {
  return (
    <li
      data-slot="turkish-line"
      data-family={family}
      data-weight={weight}
      data-italic={italic || undefined}
      className="grid gap-x-6 gap-y-1 border-t border-border pt-3 md:grid-cols-[14rem_minmax(0,1fr)] md:items-baseline"
    >
      <span className="type-meta text-muted-foreground">{label}</span>
      {/* Weights and styles are the point here, so they are set directly. */}
      <span
        lang="tr"
        className={cn(FAMILY_CLASS[family], italic && 'italic')}
        style={{ fontWeight: weight, fontSize: '2rem', lineHeight: 1.2 }}
      >
        {sample}
      </span>
    </li>
  );
}

function MotionRow({ name, value, usage }: { name: string; value: string; usage: string }) {
  return (
    <div className="grid gap-x-6 gap-y-0.5 border-t border-border py-2 md:grid-cols-[8rem_14rem_minmax(0,1fr)]">
      <dt className="type-label">{name}</dt>
      <dd>
        <Meta>{value}</Meta>
      </dd>
      <dd className="type-small text-muted-foreground">{usage}</dd>
    </div>
  );
}
