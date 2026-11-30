'use client';

import {
  EVENT_MAX_CAPACITY,
  EVENT_MIN_CAPACITY,
  LIVE_EVENT_AUDIENCES,
  LIVE_EVENT_DESCRIPTION_MAX,
  LIVE_EVENT_LOCATION_MAX,
  LIVE_EVENT_RUNNING,
  LIVE_EVENT_TITLE_MAX,
  liveDrawingSettingsSchema,
  splitParagraphs,
  type LiveDrawingSettings,
  type ManagedLiveEvent,
  type UpdateLiveEventInput,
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
import { istanbulInputToIso, isoToIstanbulInput } from '@/lib/istanbul-time';
import {
  clubLiveEventEditPath,
  clubLiveEventsManagePath,
  LIVE_EVENT_WIZARD_STEPS,
  liveEventPath,
  type LiveEventWizardStep,
} from '@/lib/live-event-paths';
import { cn } from '@/lib/utils';

import { LiveEventCover } from './live-event-cover';
import { LobbyPanel } from './lobby-panel';

/**
 * The live event wizard (ROADMAP 11.1, docs/EVENTS.md §3): the type and title start the
 * draft, then information → audience, capacity and time → durations → preview and
 * publish → the lobby. Each step is saved on its own with the version it started from;
 * once published the audience is fixed (the API enforces it; the fields say so).
 */

type SaveError =
  'LIVE_EVENT_LOCKED' | 'LIVE_EVENT_INCOMPLETE' | 'CONFLICT' | 'VALIDATION_ERROR' | 'generic';

const KNOWN_ERRORS: SaveError[] = [
  'LIVE_EVENT_LOCKED',
  'LIVE_EVENT_INCOMPLETE',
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
  location: string;
  audience: ManagedLiveEvent['audience'];
  capacity: number;
  scheduledAt: string;
  settings: LiveDrawingSettings;
}

function fieldsOf(event: ManagedLiveEvent): Fields {
  return {
    title: event.title,
    description: event.description,
    location: event.location ?? '',
    audience: event.audience,
    capacity: event.capacity,
    scheduledAt: isoToIstanbulInput(event.scheduledAt),
    settings: event.settings,
  };
}

const SETTING_LIMITS = {
  drawMinutes: liveDrawingSettingsSchema.shape.drawMinutes,
  submitGraceSeconds: liveDrawingSettingsSchema.shape.submitGraceSeconds,
  slideSeconds: liveDrawingSettingsSchema.shape.slideSeconds,
};
const limitsOf = (key: keyof typeof SETTING_LIMITS) => ({
  min: SETTING_LIMITS[key].minValue ?? 0,
  max: SETTING_LIMITS[key].maxValue ?? 0,
});
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? Math.round(value) : min));

/** What each step sends; the audience is left out once the event is out. */
function stepInput(step: LiveEventWizardStep, fields: Fields, event: ManagedLiveEvent) {
  const input: Omit<UpdateLiveEventInput, 'expectedUpdatedAt'> = {};
  if (step === 'bilgi') {
    input.title = fields.title.trim();
    input.description = fields.description;
    input.location = fields.location.trim() || null;
  }
  if (step === 'kapsam') {
    if (event.status === 'draft') input.audience = fields.audience;
    input.capacity = fields.capacity;
    input.scheduledAt = istanbulInputToIso(fields.scheduledAt);
  }
  if (step === 'sureler') input.settings = fields.settings;
  return input;
}

type Missing = 'title' | 'scheduledAt';

function missingOf(event: ManagedLiveEvent): Missing[] {
  const missing: Missing[] = [];
  if (event.title.trim() === '') missing.push('title');
  if (!event.scheduledAt) missing.push('scheduledAt');
  return missing;
}

/** Steps that save a form; the preview and the lobby act on their own. */
const FORM_STEPS: LiveEventWizardStep[] = ['bilgi', 'kapsam', 'sureler'];

export function LiveEventWizard({
  slug,
  initial,
  step,
}: {
  slug: string;
  initial: ManagedLiveEvent;
  step: LiveEventWizardStep;
}) {
  const t = useTranslations('clubs.liveEventWizard');
  const tEvents = useTranslations('liveEvents');
  const router = useRouter();
  const [event, setEvent] = useState(initial);
  const [fields, setFields] = useState(() => fieldsOf(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SaveError | null>(null);

  const draft = event.status === 'draft';
  // Nothing of the setup changes once it runs (the API says LIVE_EVENT_LOCKED).
  const finished = !['draft', 'published', 'lobby'].includes(event.status);
  const running = LIVE_EVENT_RUNNING.includes(event.status);
  const set = <K extends keyof Fields>(key: K, value: Fields[K]) =>
    setFields((current) => ({ ...current, [key]: value }));

  const go = (next: LiveEventWizardStep) => {
    setError(null);
    router.replace(clubLiveEventEditPath(slug, event.id, next), { scroll: false });
  };

  const index = LIVE_EVENT_WIZARD_STEPS.indexOf(step);
  const nextStep = LIVE_EVENT_WIZARD_STEPS[index + 1] ?? null;
  const previousStep = index > 0 ? LIVE_EVENT_WIZARD_STEPS[index - 1] : null;

  /** Saves this step; on success, moves to `next` (if any). */
  async function save(next: LiveEventWizardStep | null) {
    if (!FORM_STEPS.includes(step) || finished) return next && go(next);
    setBusy(true);
    setError(null);
    const res = await api['live-events'][':id'].$patch({
      param: { id: event.id },
      json: { expectedUpdatedAt: event.updatedAt, ...stepInput(step, fields, event) },
    });
    setBusy(false);
    if (res.status !== 200) return setError(await saveErrorOf(res));
    const saved = await res.json();
    setEvent(saved);
    setFields(fieldsOf(saved));
    toast(t('saved'));
    if (next) go(next);
  }

  async function act(action: 'publish' | 'cancel') {
    setBusy(true);
    setError(null);
    const endpoint = api['live-events'][':id'][action];
    const res = await endpoint.$post({ param: { id: event.id } });
    setBusy(false);
    if (res.status !== 200) return setError(await saveErrorOf(res));
    setEvent(await res.json());
    if (action === 'publish') toast(t('published'));
    router.refresh();
  }

  async function remove() {
    setBusy(true);
    const res = await api['live-events'][':id'].$delete({ param: { id: event.id } });
    if (res.status === 204) return router.push(clubLiveEventsManagePath(slug));
    setBusy(false);
    setError(await saveErrorOf(res));
  }

  function onSubmit(submitted: FormEvent) {
    submitted.preventDefault();
    void save(nextStep);
  }

  return (
    <div data-slot="live-event-wizard" className="grid gap-8">
      <div className="grid gap-3">
        <Link
          href={clubLiveEventsManagePath(slug)}
          className="w-fit type-label-info text-muted-foreground hover:text-foreground"
        >
          {t('back')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{tEvents(`type.${event.type}`)}</Badge>
          <Badge
            data-slot="live-event-status"
            data-status={event.status}
            variant={draft ? 'outline' : 'strong'}
          >
            {tEvents(`status.${event.status}`)}
          </Badge>
        </div>
        <h1 className="type-h2 text-balance">{event.title}</h1>
      </div>

      <nav aria-label={t('stepsLabel')}>
        <ol className="grid grid-cols-2 gap-px border border-cetvel bg-cetvel sm:grid-cols-3 lg:grid-cols-6">
          {/* The first step, done when the draft was started: the type is fixed from then on. */}
          <li className="bg-background">
            <span className="flex h-full items-center gap-2 px-4 py-3 type-label text-muted-foreground">
              <span aria-hidden className="type-meta">
                1
              </span>
              <span>
                {t('steps.tur')}
                <span className="sr-only">: </span>
                <span className="block type-label-info">{tEvents(`type.${event.type}`)}</span>
              </span>
            </span>
          </li>
          {LIVE_EVENT_WIZARD_STEPS.map((item, position) => (
            <li key={item} className="bg-background">
              <Link
                href={clubLiveEventEditPath(slug, event.id, item)}
                replace
                scroll={false}
                aria-current={item === step ? 'step' : undefined}
                className={cn(
                  'flex h-full items-center gap-2 px-4 py-3 type-label text-muted-foreground hover:text-foreground',
                  'aria-[current=step]:text-foreground aria-[current=step]:shadow-[inset_0_-3px_0_var(--color-kadmiyum)]',
                )}
              >
                <span aria-hidden className="type-meta">
                  {position + 2}
                </span>
                {t(`steps.${item}`)}
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      {running ? (
        <FormMessage tone="success">{t('runningNote')}</FormMessage>
      ) : finished ? (
        <FormMessage tone="success">{t('finishedNote')}</FormMessage>
      ) : !draft && FORM_STEPS.includes(step) ? (
        <FormMessage tone="success">{t('lockedNote')}</FormMessage>
      ) : null}

      {step === 'onizleme' ? (
        <Preview event={event} />
      ) : step === 'lobi' ? (
        <LobbyPanel event={event} onChange={setEvent} />
      ) : (
        <form noValidate className="grid gap-6" onSubmit={onSubmit}>
          <fieldset disabled={busy || finished} className="grid gap-6">
            {step === 'bilgi' ? (
              <InfoStep fields={fields} set={set} />
            ) : step === 'kapsam' ? (
              <ScopeStep fields={fields} set={set} event={event} />
            ) : (
              <DurationsStep fields={fields} set={set} />
            )}
          </fieldset>
          {step === 'bilgi' ? (
            // Outside the step's fields: the cover is saved on its own, at once.
            <LiveEventCover event={event} disabled={finished} onChange={setEvent} />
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
            <PublishBlock event={event} busy={busy} onPublish={() => void act('publish')} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" className="w-fit">
                <Link href={liveEventPath(event.slug)}>{t('view')}</Link>
              </Button>
              {finished ? null : (
                <Button type="button" className="w-fit" onClick={() => go('lobi')}>
                  {t('steps.lobi')}
                </Button>
              )}
            </div>
          )}
          {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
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
      ) : !finished ? (
        <ConfirmAction
          label={t('cancel')}
          confirm={t('cancelConfirm')}
          busyLabel={t('cancelling')}
          busy={busy}
          onConfirm={() => void act('cancel')}
        />
      ) : null}
    </div>
  );
}

type Setter = <K extends keyof Fields>(key: K, value: Fields[K]) => void;

function InfoStep({ fields, set }: { fields: Fields; set: Setter }) {
  const t = useTranslations('clubs.liveEventWizard.fields');
  const id = useId();
  return (
    <>
      <TextField
        id={`${id}-title`}
        label={t('title')}
        maxLength={LIVE_EVENT_TITLE_MAX}
        autoComplete="off"
        className="max-w-xl"
        value={fields.title}
        onChange={(event) => set('title', event.target.value)}
      />
      <Field id={`${id}-description`} label={t('description')} hint={t('descriptionHint')}>
        <Textarea
          id={`${id}-description`}
          maxLength={LIVE_EVENT_DESCRIPTION_MAX}
          className="min-h-40"
          value={fields.description}
          aria-describedby={`${id}-description-hint`}
          onChange={(event) => set('description', event.target.value)}
        />
      </Field>
      <Field id={`${id}-location`} label={t('location')} hint={t('locationHint')}>
        <Input
          id={`${id}-location`}
          maxLength={LIVE_EVENT_LOCATION_MAX}
          className="max-w-xl"
          value={fields.location}
          aria-describedby={`${id}-location-hint`}
          onChange={(event) => set('location', event.target.value)}
        />
      </Field>
    </>
  );
}

function ScopeStep({
  fields,
  set,
  event,
}: {
  fields: Fields;
  set: Setter;
  event: ManagedLiveEvent;
}) {
  const t = useTranslations('clubs.liveEventWizard.fields');
  const tEvents = useTranslations('liveEvents');
  const id = useId();
  const fixed = event.status !== 'draft';
  const minimum = Math.max(EVENT_MIN_CAPACITY, event.participantCount);
  return (
    <>
      <fieldset disabled={fixed} className="grid gap-2">
        <legend className="mb-2 type-label">{t('audience')}</legend>
        {LIVE_EVENT_AUDIENCES.map((item) => (
          <label key={item} className="flex items-center gap-3 type-body">
            <input
              type="radio"
              name={`${id}-audience`}
              className="size-4 accent-payne"
              checked={fields.audience === item}
              onChange={() => set('audience', item)}
            />
            {tEvents(`audience.${item}`)}
          </label>
        ))}
        <p className="type-label-info text-muted-foreground">{t('audienceHint')}</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`${id}-capacity`}
          label={t('capacity')}
          hint={t('capacityHint', { min: minimum, max: EVENT_MAX_CAPACITY })}
        >
          <Input
            id={`${id}-capacity`}
            type="number"
            inputMode="numeric"
            min={minimum}
            max={EVENT_MAX_CAPACITY}
            className="w-28"
            value={fields.capacity}
            aria-describedby={`${id}-capacity-hint`}
            onChange={(change) =>
              set('capacity', clamp(Number(change.target.value), minimum, EVENT_MAX_CAPACITY))
            }
          />
        </Field>
        <Field id={`${id}-scheduled`} label={t('scheduledAt')} hint={t('timezone')}>
          <Input
            id={`${id}-scheduled`}
            type="datetime-local"
            className="max-w-64"
            value={fields.scheduledAt}
            aria-describedby={`${id}-scheduled-hint`}
            onChange={(change) => set('scheduledAt', change.target.value)}
          />
        </Field>
      </div>
    </>
  );
}

function DurationsStep({ fields, set }: { fields: Fields; set: Setter }) {
  const t = useTranslations('clubs.liveEventWizard.fields');
  const id = useId();
  const setting = (key: keyof typeof SETTING_LIMITS, value: number) => {
    const { min, max } = limitsOf(key);
    set('settings', { ...fields.settings, [key]: clamp(value, min, max) });
  };
  const draw = limitsOf('drawMinutes');
  const grace = limitsOf('submitGraceSeconds');
  const slide = limitsOf('slideSeconds');
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          id={`${id}-draw`}
          label={t('drawMinutes')}
          hint={t('drawMinutesHint', { min: draw.min, max: draw.max })}
        >
          <Input
            id={`${id}-draw`}
            type="number"
            inputMode="numeric"
            min={draw.min}
            max={draw.max}
            className="w-28"
            value={fields.settings.drawMinutes}
            aria-describedby={`${id}-draw-hint`}
            onChange={(change) => setting('drawMinutes', Number(change.target.value))}
          />
        </Field>
        <Field id={`${id}-grace`} label={t('submitGrace')} hint={t('submitGraceHint')}>
          <Input
            id={`${id}-grace`}
            type="number"
            inputMode="numeric"
            min={grace.min}
            max={grace.max}
            className="w-28"
            value={fields.settings.submitGraceSeconds}
            aria-describedby={`${id}-grace-hint`}
            onChange={(change) => setting('submitGraceSeconds', Number(change.target.value))}
          />
        </Field>
        <Field id={`${id}-slide`} label={t('slideSeconds')} hint={t('slideSecondsHint')}>
          <Input
            id={`${id}-slide`}
            type="number"
            inputMode="numeric"
            min={slide.min}
            max={slide.max}
            className="w-28"
            value={fields.settings.slideSeconds}
            aria-describedby={`${id}-slide-hint`}
            onChange={(change) => setting('slideSeconds', Number(change.target.value))}
          />
        </Field>
      </div>
      <label className="flex items-center gap-3 type-body">
        <input
          type="checkbox"
          className="size-4 accent-payne"
          checked={fields.settings.anonymousVoting}
          onChange={(change) =>
            set('settings', { ...fields.settings, anonymousVoting: change.target.checked })
          }
        />
        {t('anonymousVoting')}
      </label>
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

/** The event as participants will read it, from what is saved. */
function Preview({ event }: { event: ManagedLiveEvent }) {
  const t = useTranslations('clubs.liveEventWizard');
  const tEvents = useTranslations('liveEvents');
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

  return (
    <section
      data-slot="live-event-preview"
      aria-labelledby="live-event-preview"
      className="grid gap-6"
    >
      <div className="grid gap-1">
        <h2 id="live-event-preview" className="type-h3">
          {t('preview.title')}
        </h2>
        <p className="type-label-info text-muted-foreground">{t('preview.intro')}</p>
      </div>
      <div className="grid gap-6 border border-cetvel p-6">
        <p className="type-h2 text-balance">{event.title}</p>
        {splitParagraphs(event.description).map((paragraph, index) => (
          <p key={index} className="max-w-[65ch] type-prose whitespace-pre-line">
            {paragraph}
          </p>
        ))}
        <dl className="grid gap-3 sm:grid-cols-2">
          <PreviewFact label={tEvents('page.when')}>{date(event.scheduledAt)}</PreviewFact>
          {event.location ? (
            <PreviewFact label={tEvents('page.where')}>{event.location}</PreviewFact>
          ) : null}
          <PreviewFact label={tEvents('page.who')}>
            {tEvents(`audience.${event.audience}`)}
          </PreviewFact>
          <PreviewFact label={tEvents('page.places')}>{event.capacity}</PreviewFact>
          <PreviewFact label={tEvents('page.drawTime')}>
            {tEvents('page.drawMinutes', { count: event.settings.drawMinutes })}
          </PreviewFact>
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
  event,
  busy,
  onPublish,
}: {
  event: ManagedLiveEvent;
  busy: boolean;
  onPublish: () => void;
}) {
  const t = useTranslations('clubs.liveEventWizard');
  const missing = missingOf(event);
  return (
    <div className="grid gap-3">
      {missing.length > 0 ? (
        <p data-slot="live-event-missing" className="type-body text-muted-foreground">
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
  const t = useTranslations('clubs.liveEventWizard');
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
