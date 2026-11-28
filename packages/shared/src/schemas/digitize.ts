import { z } from 'zod';

/**
 * Server digitization of a raw photo (ROADMAP 9.4, DIGITIZATION.md §4–5). The artist
 * reviews each run's result (before/after, corners, "otomatik iyileştirme") and accepts
 * one; the accepted image then goes through the normal processing.
 */

/** Fixed issue codes of the quality score (S8); the apps show their own text for each. */
export const DIGITIZE_ISSUE_CODES = [
  'GLARE',
  'BLUR',
  'UNDEREXPOSED',
  'OVEREXPOSED',
  'CORNERS_UNCERTAIN',
  'LOW_RESOLUTION',
] as const;
export type DigitizeIssueCode = (typeof DIGITIZE_ISSUE_CODES)[number];

const point = z.tuple([z.number().finite(), z.number().finite()]);

/** Four corners in the photo's pixels: top-left, top-right, bottom-right, bottom-left. */
export const digitizeCornersSchema = z.tuple([point, point, point, point]);
export type DigitizeCorners = z.infer<typeof digitizeCornersSchema>;

/** POST /artworks/:id/digitize: a new run, with the artist's corners or detected ones. */
export const digitizeRunSchema = z.object({
  /** Null: the server finds the corners itself. */
  corners: digitizeCornersSchema.nullable().default(null),
  /**
   * The camera's live detection at the shot (ROADMAP 9.6a), in the photo's pixels: a
   * candidate the server refines and weighs against its own, unlike `corners`, which it
   * takes as given. Kept for the photo's later runs when not sent again.
   */
  suggestedCorners: digitizeCornersSchema.nullable().default(null),
  /** False: corners and perspective only (S1+S2), no light, colour or detail changes. */
  enhance: z.boolean().default(true),
});
export type DigitizeRunInput = z.infer<typeof digitizeRunSchema>;

export const digitizeIssueSchema = z.object({
  code: z.enum(DIGITIZE_ISSUE_CODES),
  /** Where in the result, as fractions of its size: [x0, y0, x1, y1]; null: everywhere. */
  region: z.array(z.number()).length(4).nullable(),
});
export type DigitizeIssue = z.infer<typeof digitizeIssueSchema>;

export const digitizeResultSchema = z.object({
  corners: digitizeCornersSchema,
  /**
   * Found corners with the blank margin round the work included (paper, mat, a plain
   * backdrop), when the pipeline cut one away; the app's "Kenar boşluğunu dahil et".
   */
  alternateCorners: digitizeCornersSchema.nullable().default(null),
  cornerConfidence: z.number().min(0).max(1),
  aspectSource: z.enum(['user', 'camera', 'quad']),
  /**
   * A calibration card beside the work (ROADMAP 9.6c): `used` for the colour, or found but
   * `unusable` (a colour print, a patch in glare); null without one or with enhancement off.
   */
  calibrationCard: z.enum(['used', 'unusable']).nullable().default(null),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  quality: z.object({
    score: z.number().int().min(0).max(100),
    verdict: z.enum(['good', 'retake']),
    issues: z.array(digitizeIssueSchema),
  }),
  pipelineVersion: z.string(),
});
export type DigitizeResult = z.infer<typeof digitizeResultSchema>;

export const DIGITIZE_RUN_STATES = ['pending', 'done', 'failed'] as const;
export type DigitizeRunState = (typeof DIGITIZE_RUN_STATES)[number];

/** GET /artworks/:id/digitization (and the answer of POST …/digitize). */
export const digitizationStateSchema = z.object({
  artworkId: z.uuid(),
  /** Counts up with every run; only the latest one can be accepted. */
  run: z.number().int().min(1),
  state: z.enum(DIGITIZE_RUN_STATES),
  enhance: z.boolean(),
  /** Present when the run is done. */
  result: digitizeResultSchema.nullable(),
  /** A short-lived link to the result image, when the run is done. */
  imageUrl: z.url().nullable(),
});
export type DigitizationState = z.infer<typeof digitizationStateSchema>;

/** POST /artworks/:id/digitization/accept */
export const digitizeAcceptSchema = z.object({
  run: z.number().int().min(1),
  /** Quarter turns clockwise applied to the result (the artist's rotate button). */
  quarterTurns: z.number().int().min(0).max(3).default(0),
});
export type DigitizeAcceptInput = z.infer<typeof digitizeAcceptSchema>;
