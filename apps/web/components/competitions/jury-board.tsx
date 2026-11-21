'use client';

import {
  COMPETITION_AWARD_MAX,
  COMPETITION_WINNERS_MAX,
  type CompetitionEntry,
  type JudgeEntryInput,
} from '@tuval/shared';
import { ChevronLeftIcon, ChevronRightIcon, ExpandIcon, StarIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { toast } from 'sonner';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * The jury's screen (ROADMAP 6.7, ARCHITECTURE.md §8.6): every entry in a grid, each opened
 * large with its statement; a shortlist, disqualification, and a rank and award per entry,
 * each saved at once. Publishing sends the ranked entries as the winners. While the
 * competition is not judging (before the deadline, or once results are out) it only shows.
 */

export interface JuryEntry extends CompetitionEntry {
  /** "{title}, {artist}, {technique}", made on the server. */
  alt: string;
}

type Filter = 'all' | 'shortlist';

export function JuryBoard({
  competitionId,
  initial,
  judging,
}: {
  competitionId: string;
  initial: JuryEntry[];
  /** Marks may change: the deadline has passed and results are not out. */
  judging: boolean;
}) {
  const t = useTranslations('clubs.jury');
  const router = useRouter();
  const [entries, setEntries] = useState(initial);
  const [filter, setFilter] = useState<Filter>('all');
  const [viewing, setViewing] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<'generic' | 'rankAward' | 'duplicateRank' | null>(null);
  const [asking, setAsking] = useState(false);

  const shown = filter === 'shortlist' ? entries.filter((entry) => entry.shortlisted) : entries;
  const winners = entries
    .filter((entry) => entry.status === 'submitted' && entry.rank !== null && entry.award)
    .toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0));

  async function judge(entryId: string, input: JudgeEntryInput): Promise<boolean> {
    setBusy(entryId);
    setError(null);
    const res = await api.competitions[':id'].entries[':entryId'].$patch({
      param: { id: competitionId, entryId },
      json: input,
    });
    setBusy(null);
    if (res.status !== 200) {
      setError('generic');
      return false;
    }
    const saved = await res.json();
    setEntries((current) =>
      current.map((entry) => (entry.id === saved.id ? { ...entry, ...saved } : entry)),
    );
    return true;
  }

  async function publish() {
    const ranks = winners.map((entry) => entry.rank);
    if (new Set(ranks).size !== ranks.length) return setError('duplicateRank');
    setBusy('publish');
    setError(null);
    const res = await api.competitions[':id'].results.$post({
      param: { id: competitionId },
      json: {
        winners: winners.slice(0, COMPETITION_WINNERS_MAX).map((entry) => ({
          entryId: entry.id,
          rank: entry.rank ?? 1,
          award: entry.award ?? '',
        })),
      },
    });
    setBusy(null);
    setAsking(false);
    if (res.status !== 200) return setError('generic');
    toast(t('done'));
    router.refresh();
  }

  const current = viewing === null ? undefined : shown[viewing];
  const step = (by: number) =>
    setViewing((index) =>
      index === null || shown.length === 0 ? null : (index + by + shown.length) % shown.length,
    );
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') step(1);
    if (event.key === 'ArrowLeft') step(-1);
  };

  if (entries.length === 0) {
    return <p className="type-body text-muted-foreground">{t('empty')}</p>;
  }

  return (
    <div data-slot="jury-board" className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="group" aria-label={t('filter.label')} className="flex gap-2">
          {(['all', 'shortlist'] as const).map((item) => (
            <Button
              key={item}
              type="button"
              size="sm"
              variant={filter === item ? 'default' : 'outline'}
              aria-pressed={filter === item}
              onClick={() => {
                setFilter(item);
                setViewing(null);
              }}
            >
              {t(`filter.${item}`)}
            </Button>
          ))}
        </div>
        <p className="type-meta text-muted-foreground">
          {t('count', { count: entries.length })} ·{' '}
          {t('shortlistCount', { count: entries.filter((entry) => entry.shortlisted).length })}
        </p>
      </div>

      <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        {shown.map((entry, index) => (
          <li
            key={entry.id}
            data-slot="jury-entry"
            data-shortlisted={entry.shortlisted}
            className={cn(
              'grid content-start gap-3 border p-3',
              entry.shortlisted ? 'border-foreground' : 'border-cetvel',
              entry.status === 'disqualified' && 'opacity-60',
            )}
          >
            <button
              type="button"
              aria-label={t('viewName', { title: entry.artwork.title })}
              onClick={() => setViewing(index)}
              className="relative grid aspect-square place-items-center bg-titanyum p-[8%] focus-visible:focus-ring dark:bg-gece-paspartu"
            >
              <ArtworkImage
                image={entry.artwork.image}
                alt={entry.alt}
                sizes="(min-width: 1024px) 20rem, (min-width: 640px) 45vw, 90vw"
                className={entry.artwork.image.aspectRatio >= 1 ? 'w-full' : 'h-full'}
              />
              <ExpandIcon
                aria-hidden
                className="absolute right-2 bottom-2 size-4 text-muted-foreground"
              />
            </button>
            <EntryHeading entry={entry} />
            <EntryControls
              entry={entry}
              judging={judging}
              busy={busy === entry.id}
              onJudge={judge}
            />
          </li>
        ))}
      </ul>

      {judging ? (
        <section aria-labelledby="jury-publish" className="grid gap-3 border-t border-cetvel pt-6">
          <h2 id="jury-publish" className="type-h4">
            {t('publish')}
          </h2>
          <p className="max-w-[60ch] type-body text-muted-foreground">{t('publishHint')}</p>
          {winners.length === 0 ? (
            <p className="type-label-info text-muted-foreground">{t('noWinners')}</p>
          ) : (
            <ol data-slot="jury-winners" className="grid gap-1 type-body">
              {winners.map((entry) => (
                <li key={entry.id}>
                  {entry.rank}. {entry.award} — {entry.artwork.title}
                </li>
              ))}
            </ol>
          )}
          {asking ? (
            <div className="grid justify-items-start gap-2">
              <p role="status" className="type-body">
                {t('confirm')}
              </p>
              <div className="flex gap-2">
                <Button type="button" disabled={busy !== null} onClick={() => void publish()}>
                  {busy === 'publish' ? t('publishing') : t('publish')}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                  {t('keep')}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              className="w-fit"
              disabled={winners.length === 0 || busy !== null}
              onClick={() => setAsking(true)}
            >
              {t('publish')}
            </Button>
          )}
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="type-label-info text-destructive">
          {t(`errors.${error}`)}
        </p>
      ) : null}

      <Dialog open={current !== undefined} onOpenChange={(open) => !open && setViewing(null)}>
        {current ? (
          <DialogContent
            className="max-h-[95vh] overflow-y-auto sm:max-w-5xl"
            onKeyDown={onKeyDown}
          >
            <DialogHeader>
              <DialogTitle>{current.artwork.title}</DialogTitle>
              <DialogDescription>
                {`${current.artwork.artist.firstName} ${current.artwork.artist.lastName}`.trim()}
                {' · '}
                {t('position', { index: (viewing ?? 0) + 1, total: shown.length })}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div className="grid w-full place-items-center bg-titanyum p-[4%] dark:bg-gece-paspartu">
                <ArtworkImage
                  image={current.artwork.image}
                  alt={current.alt}
                  sizes="(min-width: 1024px) 44rem, 90vw"
                  className="max-w-full"
                  // Whole, never cropped: as wide as 70vh of height allows at its ratio.
                  style={{ width: `min(100%, calc(70vh * ${current.artwork.image.aspectRatio}))` }}
                />
              </div>
              <div className="grid content-start gap-4">
                {current.statement ? (
                  <div className="grid gap-1">
                    <p className="type-meta text-muted-foreground">{t('statement')}</p>
                    <p className="type-body whitespace-pre-line">{current.statement}</p>
                  </div>
                ) : null}
                <EntryControls
                  entry={current}
                  judging={judging}
                  busy={busy === current.id}
                  onJudge={judge}
                />
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => step(-1)}>
                    <ChevronLeftIcon aria-hidden />
                    {t('previousEntry')}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => step(1)}>
                    {t('nextEntry')}
                    <ChevronRightIcon aria-hidden />
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

function EntryHeading({ entry }: { entry: JuryEntry }) {
  const t = useTranslations('clubs.jury');
  return (
    <div className="grid gap-1">
      <p className="truncate type-label">{entry.artwork.title}</p>
      <p className="type-label-info text-muted-foreground">
        {`${entry.artwork.artist.firstName} ${entry.artwork.artist.lastName}`.trim()}
      </p>
      <div className="flex flex-wrap gap-2">
        {entry.shortlisted ? (
          <Badge variant="outline">
            <StarIcon aria-hidden />
            {t('shortlisted')}
          </Badge>
        ) : null}
        {entry.status === 'disqualified' ? (
          <Badge variant="outline">{t('disqualified')}</Badge>
        ) : null}
        {entry.rank !== null && entry.award ? (
          <Badge variant="strong">
            {entry.rank}. {entry.award}
          </Badge>
        ) : null}
      </div>
    </div>
  );
}

/** Shortlist, disqualify, and a rank with its award (saved together). */
function EntryControls({
  entry,
  judging,
  busy,
  onJudge,
}: {
  entry: JuryEntry;
  judging: boolean;
  busy: boolean;
  onJudge: (entryId: string, input: JudgeEntryInput) => Promise<boolean>;
}) {
  const t = useTranslations('clubs.jury');
  const id = useId();
  const [rank, setRank] = useState(entry.rank === null ? '' : String(entry.rank));
  const [award, setAward] = useState(entry.award ?? '');
  const [invalid, setInvalid] = useState(false);
  if (!judging) return null;
  const disqualified = entry.status === 'disqualified';

  function onPlace(event: FormEvent) {
    event.preventDefault();
    const value = rank.trim() === '' ? null : Number(rank);
    const text = award.trim() || null;
    // Both or neither: a placing has a rank and an award.
    if ((value === null) !== (text === null) || (value !== null && !(value >= 1))) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    void onJudge(entry.id, { rank: value, award: text });
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={entry.shortlisted ? 'default' : 'outline'}
          aria-pressed={entry.shortlisted}
          disabled={busy || disqualified}
          onClick={() => void onJudge(entry.id, { shortlisted: !entry.shortlisted })}
        >
          <StarIcon aria-hidden />
          {entry.shortlisted ? t('unshortlist') : t('shortlist')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void onJudge(entry.id, { disqualified: !disqualified })}
        >
          {disqualified ? t('requalify') : t('disqualify')}
        </Button>
      </div>
      {disqualified ? null : (
        <form
          noValidate
          className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-end gap-2"
          onSubmit={onPlace}
        >
          <div className="grid gap-1">
            <Label htmlFor={`${id}-rank`}>{t('rank')}</Label>
            <Input
              id={`${id}-rank`}
              type="number"
              min={1}
              max={COMPETITION_WINNERS_MAX}
              inputMode="numeric"
              value={rank}
              aria-invalid={invalid || undefined}
              onChange={(event) => setRank(event.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${id}-award`}>{t('award')}</Label>
            <Input
              id={`${id}-award`}
              maxLength={COMPETITION_AWARD_MAX}
              placeholder={t('awardPlaceholder')}
              value={award}
              aria-invalid={invalid || undefined}
              onChange={(event) => setAward(event.target.value)}
            />
          </div>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className="col-span-2 w-fit"
            disabled={busy}
          >
            {busy ? t('saving') : t('place')}
          </Button>
          {invalid ? (
            <p role="alert" className="col-span-2 type-label-info text-destructive">
              {t('errors.rankAward')}
            </p>
          ) : null}
        </form>
      )}
    </div>
  );
}
