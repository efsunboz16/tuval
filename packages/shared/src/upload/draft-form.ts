// The details form of the upload flow, in the app and on the web (ROADMAP 8.4, 12.1): text
// fields as typed, turned into the draft body the shared schema checks.
import type { z } from 'zod';

import {
  artworkDraftSchema,
  type ArtworkVisibility,
  type OwnArtwork,
  type Medium,
  type Surface,
} from '../schemas';

/** POST /artworks/drafts as a client writes it (defaults not yet applied). */
export type ArtworkDraftBody = z.input<typeof artworkDraftSchema>;

export interface DraftValues {
  title: string;
  year: string;
  medium: Medium | null;
  surface: Surface | null;
  heightCm: string;
  widthCm: string;
  tags: string;
  visibility: ArtworkVisibility;
  publicConsent: boolean;
}

export type DraftField =
  'title' | 'year' | 'medium' | 'heightCm' | 'widthCm' | 'tags' | 'visibility' | 'publicConsent';

/** In the order they appear, so the first wrong one gets the focus. */
export const DRAFT_FIELDS: readonly DraftField[] = [
  'title',
  'year',
  'medium',
  'heightCm',
  'widthCm',
  'tags',
  'visibility',
  'publicConsent',
];

export const EMPTY_DRAFT: DraftValues = {
  title: '',
  year: '',
  medium: null,
  surface: null,
  heightCm: '',
  widthCm: '',
  tags: '',
  visibility: 'profile',
  publicConsent: false,
};

/** An existing work's label, for the edit form (ROADMAP 8.6). */
export function draftValuesOf(artwork: OwnArtwork): DraftValues {
  const text = (value: number | null) => (value === null ? '' : String(value).replace('.', ','));
  return {
    title: artwork.title,
    year: text(artwork.year),
    medium: artwork.medium,
    surface: artwork.surface,
    heightCm: text(artwork.heightCm),
    widthCm: text(artwork.widthCm),
    tags: artwork.tags.join(', '),
    visibility: artwork.visibility,
    // Already in the public gallery: consent is on record (publicConsentAt).
    publicConsent: artwork.visibility === 'public',
  };
}

/** "" is an empty field; anything that is not a number stays NaN so the schema rejects it. */
function numberOf(value: string): number | null {
  // Turkish writes decimals with a comma.
  const trimmed = value.trim().replace(',', '.');
  return trimmed === '' ? null : Number(trimmed);
}

export function tagsOf(value: string): string[] {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
}

const labelSchema = artworkDraftSchema.omit({
  file: true,
  uploadSessionId: true,
  source: true,
  extraFrames: true,
});

export type DraftCheck =
  { ok: true; draft: Omit<ArtworkDraftBody, 'file'> } | { ok: false; fields: DraftField[] };

/** The draft without its file, or the fields to fix. */
export function checkDraft(values: DraftValues): DraftCheck {
  const fields = new Set<DraftField>();
  if (values.visibility === 'public' && !values.publicConsent) fields.add('publicConsent');
  const body = {
    title: values.title,
    year: numberOf(values.year),
    medium: values.medium ?? undefined,
    surface: values.surface,
    heightCm: numberOf(values.heightCm),
    widthCm: numberOf(values.widthCm),
    tags: tagsOf(values.tags),
    visibility: values.visibility,
    ...(values.visibility === 'public' ? { publicConsent: values.publicConsent } : {}),
  };
  const parsed = labelSchema.safeParse(body);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = DRAFT_FIELDS.find((candidate) => candidate === issue.path[0]);
      if (field) fields.add(field);
    }
  }
  if (fields.size > 0 || !parsed.success) {
    return { ok: false, fields: DRAFT_FIELDS.filter((field) => fields.has(field)) };
  }
  return { ok: true, draft: parsed.data };
}
