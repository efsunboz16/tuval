import { tokens, type TypeRole } from '@tuval/tokens';
import type { TextStyle } from 'react-native';

/**
 * The app's theme: the design tokens (packages/tokens) as React Native styles. The web
 * reads the same values as CSS variables, so both stay one design (ARCHITECTURE.md §9).
 */
export const colors = tokens.colors;
export const spacing = tokens.spacing;
export const radius = tokens.radius;
/** Field boundary (3:1 on light surfaces) and the full-strength rule. */
export const lines = { input: tokens.lines.light.input, cetvel: tokens.lines.light.cetvel };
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
