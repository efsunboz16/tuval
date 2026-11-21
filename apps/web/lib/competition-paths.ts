/** Competition addresses (ROADMAP 6.7). Free of server-only imports, so client components use them too. */

import { clubPath } from '@/lib/club-paths';

export const COMPETITIONS_PATH = '/yarismalar';

export function competitionPath(slug: string): string {
  return `${COMPETITIONS_PATH}/${slug}`;
}

/** The club's competitions in its management: the list, a competition's wizard, its jury. */
export function clubCompetitionsManagePath(slug: string): string {
  return `${clubPath(slug)}/yonetim/yarismalar`;
}

/** The wizard's steps, as `?adim=` names them. */
export const WIZARD_STEPS = ['bilgi', 'kurallar', 'kosullar', 'onizleme'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export function clubCompetitionEditPath(slug: string, id: string, step?: WizardStep): string {
  const base = `${clubCompetitionsManagePath(slug)}/${id}`;
  return step && step !== 'bilgi' ? `${base}?adim=${step}` : base;
}

export function clubCompetitionJuryPath(slug: string, id: string): string {
  return `${clubCompetitionsManagePath(slug)}/${id}/juri`;
}
