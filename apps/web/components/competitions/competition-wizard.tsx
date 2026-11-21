'use client';

import {
  COMPETITION_DESCRIPTION_MAX,
  COMPETITION_ENTRIES_PER_USER_MAX,
  COMPETITION_ENTRIES_VISIBILITIES,
  COMPETITION_ELIGIBILITIES,
  COMPETITION_PRIZES_MAX,
  COMPETITION_RULES_MAX,
  COMPETITION_TITLE_MAX,
  MEDIUMS,
  splitParagraphs,
  type CompetitionPerson,
  type ManagedCompetition,
  type Medium,
  type UpdateCompetitionInput,
} from '@tuval/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { FormMessage, TextField } from '@/components/auth/fields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { errorCodeOf } from '@/lib/api-error';
import {
  clubCompetitionEditPath,
  clubCompetitionsManagePath,
  competitionPath,
  WIZARD_STEPS,
  type WizardStep,
} from '@/lib/competition-paths';
import { istanbulInputToIso, isoToIstanbulInput } from '@/lib/istanbul-time';
import { cn } from '@/lib/utils';

import { CompetitionCover } from './competition-cover';

/**
 * The competition wizard (ROADMAP 6.7): information → rules and dates → entry conditions
 * → preview and publish. Each step is saved on its own with the version it started from;
 * once published, the entry conditions and judges are fixed and the deadline only moves
 * later (the API enforces it; the fields here say so).
 */

type SaveError =
  | 'COMPETITION_DATES_INVALID'
  | 'COMPETITION_LOCKED'
  | 'COMPETITION_INCOMPLETE'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'generic';

const KNOWN_ERRORS: SaveError[] = [
  'COMPETITION_DATES_INVALID',
  'COMPETITION_LOCKED',
  'COMPETITION_INCOMPLETE',
  'CONFLICT',
  'VALIDATION_ERROR',
];

async function saveErrorOf(res: Response): Promise<SaveError> {
  const code = await errorCodeOf(res);
  return KNOWN_ERRORS.find((known) => known === code) ?? 'generic';
}

interface Fields {
  title: string;
  description: string;
  prizes: string;
  rules: string;
  startsAt: string;
  submissionDeadline: string;
  resultsAt: string;
  eligibility: ManagedCompetition['eligibility'];
  /** Empty: any technique. */
  allowedMedia: Medium[];
  maxEntriesPerUser: number;
  entriesVisibility: ManagedCompetition['entriesVisibility'];
  adminsCanEnter: boolean;
  judges: string[];
}

function fieldsOf(competition: ManagedCompetition): Fields {
  return {
    title: competition.title,
    description: competition.description,
    prizes: competition.prizes ?? '',
    rules: competition.rules.join('\n'),
    startsAt: isoToIstanbulInput(competition.startsAt),
    submissionDeadline: isoToIstanbulInput(competition.submissionDeadline),
    resultsAt: isoToIstanbulInput(competition.resultsAt),
    eligibility: competition.eligibility,
    allowedMedia: competition.allowedMedia ?? [],
    maxEntriesPerUser: competition.maxEntriesPerUser,
    entriesVisibility: competition.entriesVisibility,
    adminsCanEnter: competition.adminsCanEnter,
    judges: competition.judges.map((judge) => judge.userId),
  };
}

const rulesOf = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, COMPETITION_RULES_MAX);

/** What each step sends; fixed fields are left out once the competition is out. */
function stepInput(step: WizardStep, fields: Fields, competition: ManagedCompetition) {
  const draft = competition.phase === 'draft';
  const input: Omit<UpdateCompetitionInput, 'expectedUpdatedAt'> = {};
  if (step === 'bilgi') {
    input.title = fields.title.trim();
    input.description = fields.description;
    input.prizes = fields.prizes.trim() || null;
  }
  if (step === 'kurallar') {
    input.rules = rulesOf(fields.rules);
    if (draft || competition.phase === 'upcoming') {
      input.startsAt = istanbulInputToIso(fields.startsAt);
    }
    if (competition.phase !== 'judging') {
      input.submissionDeadline = istanbulInputToIso(fields.submissionDeadline);
    }
    input.resultsAt = istanbulInputToIso(fields.resultsAt);
  }
  if (step === 'kosullar') {
    input.entriesVisibility = fields.entriesVisibility;
    if (draft) {
      input.eligibility = fields.eligibility;
      input.allowedMedia = fields.allowedMedia.length > 0 ? fields.allowedMedia : null;
      input.maxEntriesPerUser = fields.maxEntriesPerUser;
      input.adminsCanEnter = fields.adminsCanEnter;
      input.judges = fields.judges;
    }
  }
  return input;
}

/** What publishing still needs, as the API checks it. */
type Missing = 'title' | 'description' | 'startsAt' | 'submissionDeadline';

function missingOf(competition: ManagedCompetition): Missing[] {
  const missing: Missing[] = [];
  if (competition.title.trim() === '') missing.push('title');
  if (splitParagraphs(competition.description).length === 0) missing.push('description');
  if (!competition.startsAt) missing.push('startsAt');
  if (!competition.submissionDeadline) missing.push('submissionDeadline');
  return missing;
}

export function CompetitionWizard({
  slug,
  initial,
  step,
  admins,
}: {
  slug: string;
  initial: ManagedCompetition;
  step: WizardStep;
  /** The club's admins and owner: who may judge. */
  admins: CompetitionPerson[];
}) {
  const t = useTranslations('clubs.competitionWizard');
  const tPhase = useTranslations('competitions.phase');
  const router = useRouter();
  const [competition, setCompetition] = useState(initial);
  const [fields, setFields] = useState(() => fieldsOf(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SaveError | null>(null);

  const finished = competition.phase === 'results' || competition.phase === 'cancelled';
  const draft = competition.phase === 'draft';
  const set = <K extends keyof Fields>(key: K, value: Fields[K]) =>
    setFields((current) => ({ ...current, [key]: value }));

  const go = (next: WizardStep) => {
    setError(null);
    router.replace(clubCompetitionEditPath(slug, competition.id, next), { scroll: false });
  };

  /** Saves this step; on success, moves to `next` (if any). */
  async function save(next: WizardStep | null) {
    if (step === 'onizleme' || finished) return next && go(next);
    setBusy(true);
    setError(null);
    const res = await api.competitions[':id'].$patch({
      param: { id: competition.id },
      json: { expectedUpdatedAt: competition.updatedAt, ...stepInput(step, fields, competition) },
    });
    setBusy(false);
    if (res.status !== 200) return setError(await saveErrorOf(res));
    const saved = await res.json();
    setCompetition(saved);
    setFields(fieldsOf(saved));
    toast(t('saved'));
    if (next) go(next);
  }

  async function publish() {
    setBusy(true);
    setError(null);
    const res = await api.competitions[':id'].publish.$post({ param: { id: competition.id } });
    setBusy(false);
    if (res.status !== 200) return setError(await saveErrorOf(res));
    setCompetition(await res.json());
    toast(t('published'));
    router.refresh();
  }

  async function cancel() {
    setBusy(true);
    const res = await api.competitions[':id'].cancel.$post({ param: { id: competition.id } });
    setBusy(false);
    if (res.status !== 200) return setError(await saveErrorOf(res));
    setCompetition(await res.json());
    router.refresh();
  }

  async function remove() {
    setBusy(true);
    const res = await api.competitions[':id'].$delete({ param: { id: competition.id } });
    if (res.status === 204) return router.push(clubCompetitionsManagePath(slug));
    setBusy(false);
    setError(await saveErrorOf(res));
  }

  const index = WIZARD_STEPS.indexOf(step);
  const nextStep = WIZARD_STEPS[index + 1] ?? null;
  const previousStep = index > 0 ? WIZARD_STEPS[index - 1] : null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void save(nextStep);
  }

  return (
    <div data-slot="competition-wizard" className="grid gap-8">
      <div className="grid gap-3">
        <Link
          href={clubCompetitionsManagePath(slug)}
          className="w-fit type-label-info text-muted-foreground hover:text-foreground"
        >
          {t('back')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            data-slot="competition-status"
            data-phase={competition.phase}
            variant={draft ? 'outline' : 'strong'}
          >
            {tPhase(competition.phase)}
          </Badge>
        </div>
        <h1 className="type-h2 text-balance">{competition.title}</h1>
      </div>

      <nav aria-label={t('stepsLabel')}>
        <ol className="grid gap-px border border-cetvel bg-cetvel sm:grid-cols-4">
          {WIZARD_STEPS.map((item, position) => (
            <li key={item} className="bg-background">
              <Link
                href={clubCompetitionEditPath(slug, competition.id, item)}
                replace
                scroll={false}
                aria-current={item === step ? 'step' : undefined}
                className={cn(
                  'flex h-full items-center gap-2 px-4 py-3 type-label text-muted-foreground hover:text-foreground',
                  'aria-[current=step]:text-foreground aria-[current=step]:shadow-[inset_0_-3px_0_var(--color-kadmiyum)]',
                )}
              >
                <span aria-hidden className="type-meta">
                  {position + 1}
                </span>
                {t(`steps.${item}`)}
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      {finished ? (
        <FormMessage tone="success">{t('finishedNote')}</FormMessage>
      ) : !draft ? (
        <FormMessage tone="success">{t('lockedNote')}</FormMessage>
      ) : null}

      {step === 'onizleme' ? (
        <Preview competition={competition} />
      ) : (
        <form noValidate className="grid gap-6" onSubmit={onSubmit}>
          <fieldset disabled={busy || finished} className="grid gap-6">
            {step === 'bilgi' ? (
              <InfoStep fields={fields} set={set} />
            ) : step === 'kurallar' ? (
              <RulesStep fields={fields} set={set} competition={competition} />
            ) : (
              <ConditionsStep fields={fields} set={set} competition={competition} admins={admins} />
            )}
          </fieldset>
          {step === 'bilgi' ? (
            // Outside the step's fields: the cover is saved on its own, at once.
            <CompetitionCover
              competition={competition}
              disabled={finished}
              onChange={setCompetition}
            />
          ) : null}
          {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
          {finished ? null : (
            <div className="flex flex-wrap gap-2">
              {previousStep ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => go(previousStep)}
                >
                  {t('previous')}
                </Button>
              ) : null}
              <Button type="submit" disabled={busy}>
                {busy ? t('saving') : nextStep ? t('save') : t('saveOnly')}
              </Button>
            </div>
          )}
        </form>
      )}

      {step === 'onizleme' ? (
        <div className="grid gap-4 border-t border-cetvel pt-6">
          {draft ? (
            <PublishBlock competition={competition} busy={busy} onPublish={() => void publish()} />
          ) : (
            <Button asChild variant="outline" className="w-fit">
              <Link href={competitionPath(competition.slug)}>{t('view')}</Link>
            </Button>
          )}
          {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
          {previousStep ? (
            <Button
              type="button"
              variant="ghost"
              className="w-fit"
              onClick={() => go(previousStep)}
            >
              {t('previous')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {draft ? (
        <ConfirmAction
          label={t('delete')}
          confirm={t('deleteConfirm')}
          busyLabel={t('deleting')}
          busy={busy}
          onConfirm={() => void remove()}
        />
      ) : competition.phase === 'open' ||
        competition.phase === 'upcoming' ||
        competition.phase === 'judging' ? (
        <ConfirmAction
          label={t('cancel')}
          confirm={t('cancelConfirm')}
          busyLabel={t('cancelling')}
          busy={busy}
          onConfirm={() => void cancel()}
        />
      ) : null}
    </div>
  );
}

type Setter = <K extends keyof Fields>(key: K, value: Fields[K]) => void;

function InfoStep({ fields, set }: { fields: Fields; set: Setter }) {
  const t = useTranslations('clubs.competitionWizard.fields');
  const id = useId();
  return (
    <>
      <TextField
        id={`${id}-title`}
        label={t('title')}
        maxLength={COMPETITION_TITLE_MAX}
        autoComplete="off"
        className="max-w-xl"
        value={fields.title}
        onChange={(event) => set('title', event.target.value)}
      />
      <Field id={`${id}-description`} label={t('description')} hint={t('descriptionHint')}>
        <Textarea
          id={`${id}-description`}
          maxLength={COMPETITION_DESCRIPTION_MAX}
          className="min-h-40"
          value={fields.description}
          aria-describedby={`${id}-description-hint`}
          onChange={(event) => set('description', event.target.value)}
        />
      </Field>
      <Field id={`${id}-prizes`} label={t('prizes')} hint={t('prizesHint')}>
        <Input
          id={`${id}-prizes`}
          maxLength={COMPETITION_PRIZES_MAX}
          className="max-w-xl"
          value={fields.prizes}
          aria-describedby={`${id}-prizes-hint`}
          onChange={(event) => set('prizes', event.target.value)}
        />
      </Field>
    </>
  );
}

function RulesStep({
  fields,
  set,
  competition,
}: {
  fields: Fields;
  set: Setter;
  competition: ManagedCompetition;
}) {
  const t = useTranslations('clubs.competitionWizard.fields');
  const id = useId();
  const startFixed = competition.phase !== 'draft' && competition.phase !== 'upcoming';
  return (
    <>
      <Field id={`${id}-rules`} label={t('rules')} hint={t('rulesHint')}>
        <Textarea
          id={`${id}-rules`}
          className="min-h-32"
          value={fields.rules}
          aria-describedby={`${id}-rules-hint`}
          onChange={(event) => set('rules', event.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${id}-starts`} label={t('startsAt')}>
          <Input
            id={`${id}-starts`}
            type="datetime-local"
            disabled={startFixed}
            value={fields.startsAt}
            onChange={(event) => set('startsAt', event.target.value)}
          />
        </Field>
        <Field id={`${id}-deadline`} label={t('deadline')}>
          <Input
            id={`${id}-deadline`}
            type="datetime-local"
            disabled={competition.phase === 'judging'}
            value={fields.submissionDeadline}
            onChange={(event) => set('submissionDeadline', event.target.value)}
          />
        </Field>
        <Field id={`${id}-results`} label={t('resultsAt')}>
          <Input
            id={`${id}-results`}
            type="datetime-local"
            value={fields.resultsAt}
            onChange={(event) => set('resultsAt', event.target.value)}
          />
        </Field>
      </div>
      <p className="type-label-info text-muted-foreground">{t('timezone')}</p>
    </>
  );
}

function ConditionsStep({
  fields,
  set,
  competition,
  admins,
}: {
  fields: Fields;
  set: Setter;
  competition: ManagedCompetition;
  admins: CompetitionPerson[];
}) {
  const t = useTranslations('clubs.competitionWizard.fields');
  const tArt = useTranslations('art.medium');
  const id = useId();
  const fixed = competition.phase !== 'draft';
  const toggle = <T extends string>(list: T[], item: T) =>
    list.includes(item) ? list.filter((value) => value !== item) : [...list, item];

  return (
    <>
      <fieldset disabled={fixed} className="grid gap-2">
        <legend className="mb-2 type-label">{t('eligibility')}</legend>
        {COMPETITION_ELIGIBILITIES.map((item) => (
          <label key={item} className="flex items-center gap-3 type-body">
            <input
              type="radio"
              name={`${id}-eligibility`}
              className="size-4 accent-payne"
              checked={fields.eligibility === item}
              onChange={() => set('eligibility', item)}
            />
            {t(`eligibilityOptions.${item}`)}
          </label>
        ))}
      </fieldset>

      <fieldset disabled={fixed} className="grid gap-2">
        <legend className="mb-2 type-label">{t('media')}</legend>
        <p className="type-label-info text-muted-foreground">{t('anyMedium')}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {MEDIUMS.map((medium) => (
            <label key={medium} className="flex items-center gap-3 type-body">
              <input
                type="checkbox"
                className="size-4 accent-payne"
                checked={fields.allowedMedia.includes(medium)}
                onChange={() => set('allowedMedia', toggle(fields.allowedMedia, medium))}
              />
              {tArt(medium)}
            </label>
          ))}
        </div>
      </fieldset>

      <Field id={`${id}-per-user`} label={t('perUser')}>
        <Input
          id={`${id}-per-user`}
          type="number"
          min={1}
          max={COMPETITION_ENTRIES_PER_USER_MAX}
          disabled={fixed}
          className="w-24"
          value={fields.maxEntriesPerUser}
          onChange={(event) =>
            set(
              'maxEntriesPerUser',
              Math.min(
                COMPETITION_ENTRIES_PER_USER_MAX,
                Math.max(1, Number(event.target.value) || 1),
              ),
            )
          }
        />
      </Field>

      <fieldset className="grid gap-2">
        <legend className="mb-2 type-label">{t('entriesVisibility')}</legend>
        {COMPETITION_ENTRIES_VISIBILITIES.map((item) => (
          <label key={item} className="flex items-center gap-3 type-body">
            <input
              type="radio"
              name={`${id}-visibility`}
              className="size-4 accent-payne"
              checked={fields.entriesVisibility === item}
              disabled={competition.phase === 'judging'}
              onChange={() => set('entriesVisibility', item)}
            />
            {t(`visibilityOptions.${item}`)}
          </label>
        ))}
      </fieldset>

      <label className="flex items-center gap-3 type-body">
        <input
          type="checkbox"
          className="size-4 accent-payne"
          disabled={fixed}
          checked={fields.adminsCanEnter}
          onChange={(event) => set('adminsCanEnter', event.target.checked)}
        />
        {t('adminsCanEnter')}
      </label>

      <fieldset disabled={fixed} className="grid gap-2">
        <legend className="mb-1 type-label">{t('judges')}</legend>
        <p className="mb-1 type-label-info text-muted-foreground">{t('judgesHint')}</p>
        {admins.map((admin) => (
          <label key={admin.userId} className="flex items-center gap-3 type-body">
            <input
              type="checkbox"
              className="size-4 accent-payne"
              checked={fields.judges.includes(admin.userId)}
              onChange={() => set('judges', toggle(fields.judges, admin.userId))}
            />
            {`${admin.firstName} ${admin.lastName}`.trim()}
            <span className="type-label-info text-muted-foreground">@{admin.username}</span>
          </label>
        ))}
      </fieldset>
    </>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="type-label-info text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** The competition as entrants will read it, from what is saved. */
function Preview({ competition }: { competition: ManagedCompetition }) {
  const t = useTranslations('clubs.competitionWizard');
  const tPage = useTranslations('competitions.page');
  const tArt = useTranslations('art.medium');
  const format = useFormatter();
  const date = (iso: string | null) =>
    iso
      ? format.dateTime(new Date(iso), {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '—';
  const { judges } = competition;

  return (
    <section
      data-slot="competition-preview"
      aria-labelledby="competition-preview"
      className="grid gap-6"
    >
      <div className="grid gap-1">
        <h2 id="competition-preview" className="type-h3">
          {t('preview.title')}
        </h2>
        <p className="type-label-info text-muted-foreground">{t('preview.intro')}</p>
      </div>
      <div className="grid gap-6 border border-cetvel p-6">
        <p className="type-h2 text-balance">{competition.title}</p>
        {splitParagraphs(competition.description).map((paragraph, index) => (
          <p key={index} className="max-w-[65ch] type-prose whitespace-pre-line">
            {paragraph}
          </p>
        ))}
        {competition.rules.length > 0 ? (
          <div className="grid gap-2">
            <p className="type-label">{tPage('rules')}</p>
            <ul className="grid list-disc gap-1 pl-6 type-body">
              {competition.rules.map((rule, index) => (
                <li key={index}>{rule}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <dl className="grid gap-3 sm:grid-cols-2">
          <PreviewFact label={tPage('startsAt')}>{date(competition.startsAt)}</PreviewFact>
          <PreviewFact label={tPage('deadline')}>
            {date(competition.submissionDeadline)}
          </PreviewFact>
          {competition.resultsAt ? (
            <PreviewFact label={tPage('resultsAt')}>{date(competition.resultsAt)}</PreviewFact>
          ) : null}
          <PreviewFact label={tPage('who')}>
            {tPage(`eligibility.${competition.eligibility}`)}
          </PreviewFact>
          <PreviewFact label={tPage('media')}>
            {competition.allowedMedia
              ? competition.allowedMedia.map((medium) => tArt(medium)).join(', ')
              : tPage('anyMedium')}
          </PreviewFact>
          <PreviewFact label={tPage('perUserLabel')}>{competition.maxEntriesPerUser}</PreviewFact>
          {competition.prizes ? (
            <PreviewFact label={tPage('prizes')}>{competition.prizes}</PreviewFact>
          ) : null}
          {judges.length > 0 ? (
            <PreviewFact label={tPage('judges')}>
              {judges.map((judge) => `${judge.firstName} ${judge.lastName}`.trim()).join(', ')}
            </PreviewFact>
          ) : null}
        </dl>
      </div>
    </section>
  );
}

function PreviewFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="type-meta text-muted-foreground">{label}</dt>
      <dd className="type-body">{children}</dd>
    </div>
  );
}

function PublishBlock({
  competition,
  busy,
  onPublish,
}: {
  competition: ManagedCompetition;
  busy: boolean;
  onPublish: () => void;
}) {
  const t = useTranslations('clubs.competitionWizard');
  const missing = missingOf(competition);
  return (
    <div className="grid gap-3">
      {missing.length > 0 ? (
        <p data-slot="competition-missing" className="type-body text-muted-foreground">
          {t('preview.missing', {
            fields: missing.map((field) => t(`preview.fieldNames.${field}`)).join(', '),
          })}
        </p>
      ) : null}
      <Button
        type="button"
        className="w-fit"
        disabled={busy || missing.length > 0}
        onClick={onPublish}
      >
        {busy ? t('publishing') : t('publish')}
      </Button>
    </div>
  );
}

/** A destructive action asked twice: the button, then "are you sure" in place. */
function ConfirmAction({
  label,
  confirm,
  busyLabel,
  busy,
  onConfirm,
}: {
  label: string;
  confirm: string;
  busyLabel: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations('clubs.competitionWizard');
  const [asking, setAsking] = useState(false);
  return (
    <div className="grid justify-items-start gap-3 border-t border-cetvel pt-6">
      {asking ? (
        <>
          <p role="status" className="type-body">
            {confirm}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
              {busy ? busyLabel : label}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
              {t('keep')}
            </Button>
          </div>
        </>
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="-ml-3 text-destructive"
          onClick={() => setAsking(true)}
        >
          {label}
        </Button>
      )}
    </div>
  );
}
