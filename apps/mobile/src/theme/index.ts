import { tokens, type TypeRole } from '@tuval/tokens';
import type { TextStyle } from 'react-native';

/**
 * The app's theme: the design tokens (packages/tokens) as React Native styles. The web
 * reads the same values as CSS variables, so both stay one design (ARCHITECTURE.md §9).
 */
/** Fixed pigments, for the few places that must not follow the scheme (the studio). */
export const pigments = tokens.colors;
export const spacing = tokens.spacing;
/** Wall colours with their readable text colours (DESIGN.md §2.3). */
export const walls = tokens.walls;
export type WallTheme = (typeof tokens.walls)[keyof typeof tokens.walls];
/** The camera and lightbox background: a dark studio (DESIGN.md §5.4). */
export const STUDIO = tokens.dark.background;
/** Text and surfaces on the studio background. */
export const studio = tokens.dark;
/** Picture fade-in (DESIGN.md §6: 220 ms). */
export const FADE_MS = tokens.duration.base;
export const radius = tokens.radius;
/** Thumb-friendly control height (DESIGN.md §5.4: touch targets ≥ 44 pt). */
export const CONTROL_HEIGHT = 48;

type RoleName = keyof typeof tokens.type;

/** A type role as a Text style: family and weight select the embedded face (app.config.ts). */
export function type(role: RoleName): TextStyle {
  const value: TypeRole = tokens.type[role];
  return {
    fontFamily: tokens.fonts[value.family].mobile,
    fontSize: value.size,
    lineHeight: Math.round(value.size * value.lineHeight),
    fontWeight: String(value.weight) as TextStyle['fontWeight'],
    ...(value.letterSpacing === undefined
      ? {}
      : { letterSpacing: value.letterSpacing * value.size }),
    ...(value.italic ? { fontStyle: 'italic' as const } : {}),
  };
}

export { palettes, type Palette, type Scheme } from './palette';
export {
  makeStyles,
  restoreSchemePreference,
  SCHEME_PREFERENCES,
  setSchemePreference,
  useColors,
  useScheme,
  useSchemePreference,
  type SchemePreference,
} from './scheme';
