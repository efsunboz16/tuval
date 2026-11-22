import { tokens, type WallTheme } from '@tuval/tokens';

export type Scheme = 'light' | 'dark';

/**
 * The app's colours by role, one set per scheme. Screens use roles rather than pigments
 * so the same style works on paper and in "Gece galerisi" (DESIGN.md §2.2).
 */
export interface Palette {
  /** Body text, icons, the primary button fill. */
  text: string;
  /** Secondary text. */
  muted: string;
  /** The page surface: paper by day, the deep prusya by night. */
  paper: string;
  /** Quiet blocks on the page: skeletons, chips, tinted rows. */
  wall: string;
  /** The passe-partout around a work. */
  passepartout: string;
  /** The single accent. Text on it is always `onAccent`. */
  accent: string;
  onAccent: string;
  success: string;
  danger: string;
  warning: string;
  /** 12% edge for cards and dividers. */
  border: string;
  /** Field boundary (3:1, WCAG 1.4.11). */
  input: string;
  /** Full-strength structural rule. */
  cetvel: string;
  /** The default wall for works shown outside a portfolio. */
  wallTheme: WallTheme;
}

const { colors, dark, lines, walls } = tokens;

export const palettes: Record<Scheme, Palette> = {
  light: {
    text: colors.payne,
    muted: colors.grafit,
    paper: colors.titanyum,
    wall: colors.gesso,
    passepartout: colors.titanyum,
    accent: colors.kadmiyum,
    onAccent: colors.payne,
    success: colors.krom,
    danger: colors.alizarin,
    warning: colors.okr,
    border: lines.light.border,
    input: lines.light.input,
    cetvel: lines.light.cetvel,
    wallTheme: walls.gesso,
  },
  dark: {
    text: dark.text,
    muted: dark.textSecondary,
    paper: dark.background,
    wall: dark.surface,
    passepartout: dark.passepartout,
    accent: colors.kadmiyum,
    onAccent: colors.payne,
    success: dark.status.krom,
    danger: dark.status.alizarin,
    warning: dark.status.okr,
    border: lines.dark.border,
    input: lines.dark.input,
    cetvel: lines.dark.cetvel,
    wallTheme: walls.prusya,
  },
};
