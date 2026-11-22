// The competition form on the phone (ROADMAP 8.7), the web wizard's fields in one page.
// Saving sends only what changed: once a competition is out its entry conditions are
// fixed (COMPETITION_LOCKED), so an untouched field must not be sent again.
import {
  updateCompetitionSchema,
  type ManagedCompetition,
  type Medium,
  type UpdateCompetitionInput,
} from '@tuval/shared';

import { formatDateInput, parseDateInput } from './date-input';

export interface CompetitionValues {
  title: string;
  /** Paragraphs parted by blank lines, as the API keeps it. */
  description: string;
  /** One rule a line. */
  rules: string;
  prizes: string;
  startsAt: string;
  submissionDeadline: string;
  resultsAt: string;
  eligibility: ManagedCompetition['eligibility'];
  /** null: any technique. */
  allowedMedia: Medium[] | null;
  maxEntriesPerUser: number;
  entriesVisibility: ManagedCompetition['entriesVisibility'];
  adminsCanEnter: boolean;
  judges: string[];
}

export type CompetitionField =
  | 'title'
  | 'description'
  | 'rules'
  | 'prizes'
  | 'startsAt'
  | 'submissionDeadline'
  | 'resultsAt'
  | 'allowedMedia'
  | 'judges';

export function competitionValuesOf(competition: ManagedCompetition): CompetitionValues {
  return {
    title: competition.title,
    description: competition.description,
    rules: competition.rules.join('\n'),
    prizes: competition.prizes ?? '',
    startsAt: formatDateInput(competition.startsAt),
    submissionDeadline: formatDateInput(competition.submissionDeadline),
    resultsAt: formatDateInput(competition.resultsAt),
    eligibility: competition.eligibility,
    allowedMedia: competition.allowedMedia,
    maxEntriesPerUser: competition.maxEntriesPerUser,
    entriesVisibility: competition.entriesVisibility,
    adminsCanEnter: competition.adminsCanEnter,
    judges: competition.judges.map((judge) => judge.userId),
  };
}

type Editable = Omit<UpdateCompetitionInput, 'expectedUpdatedAt' | 'cover'>;

/** A typed date: empty is null, anything else must read as a date. */
function dateOf(text: string, defaultTime: string): string | null | undefined {
  if (text.trim() === '') return null;
  return parseDateInput(text, defaultTime) ?? undefined;
}

export type CompetitionCheck =
  { ok: true; input: Required<Editable> } | { ok: false; fields: CompetitionField[] };

/** The form as the API's fields, or the fields to fix (in form order). */
export function checkCompetition(values: CompetitionValues): CompetitionCheck {
  const fields: CompetitionField[] = [];
  const startsAt = dateOf(values.startsAt, '00:00');
  const submissionDeadline = dateOf(values.submissionDeadline, '23:59');
  const resultsAt = dateOf(values.resultsAt, '12:00');
  if (startsAt === undefined) fields.push('startsAt');
  if (submissionDeadline === undefined) fields.push('submissionDeadline');
  if (resultsAt === undefined) fields.push('resultsAt');
  if (startsAt && submissionDeadline && submissionDeadline <= startsAt) {
    fields.push('submissionDeadline');
  }

  const input = {
    title: values.title.trim(),
    description: values.description.trim(),
    rules: values.rules
      .split('\n')
      .map((rule) => rule.trim())
      .filter((rule) => rule !== ''),
    prizes: values.prizes.trim() === '' ? null : values.prizes.trim(),
    startsAt: startsAt ?? null,
    submissionDeadline: submissionDeadline ?? null,
    resultsAt: resultsAt ?? null,
    eligibility: values.eligibility,
    allowedMedia: values.allowedMedia,
    maxEntriesPerUser: values.maxEntriesPerUser,
    entriesVisibility: values.entriesVisibility,
    adminsCanEnter: values.adminsCanEnter,
    judges: values.judges,
  };

  const parsed = updateCompetitionSchema.safeParse({
    expectedUpdatedAt: new Date(0).toISOString(),
    ...input,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (
        typeof field === 'string' &&
        ['title', 'description', 'rules', 'prizes', 'allowedMedia', 'judges'].includes(field) &&
        !fields.includes(field as CompetitionField)
      ) {
        fields.push(field as CompetitionField);
      }
    }
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, input };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Only the fields that differ from the competition as loaded, with its version. */
export function competitionPatch(
  competition: ManagedCompetition,
  input: Required<Editable>,
): UpdateCompetitionInput {
  const before: Required<Editable> = {
    title: competition.title,
    description: competition.description,
    rules: competition.rules,
    prizes: competition.prizes,
    startsAt: competition.startsAt,
    submissionDeadline: competition.submissionDeadline,
    resultsAt: competition.resultsAt,
    eligibility: competition.eligibility,
    allowedMedia: competition.allowedMedia,
    maxEntriesPerUser: competition.maxEntriesPerUser,
    entriesVisibility: competition.entriesVisibility,
    adminsCanEnter: competition.adminsCanEnter,
    judges: competition.judges.map((judge) => judge.userId),
  };
  const patch: UpdateCompetitionInput = { expectedUpdatedAt: competition.updatedAt };
  for (const key of Object.keys(input) as (keyof Editable)[]) {
    const value = input[key];
    const old = before[key];
    // Dates compare as instants: the API may write them with or without milliseconds.
    const changed =
      key === 'startsAt' || key === 'submissionDeadline' || key === 'resultsAt'
        ? (value ? new Date(value as string).getTime() : null) !==
          (old ? new Date(old as string).getTime() : null)
        : !same(value, old);
    if (changed) Object.assign(patch, { [key]: value });
  }
  return patch;
}
