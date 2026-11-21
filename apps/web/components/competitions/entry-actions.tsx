'use client';

import { COMPETITION_STATEMENT_MAX, type ArtworkSummary } from '@tuval/shared';
import { CheckIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * Entering a competition and withdrawing (ROADMAP 6.7, DESIGN.md §6: "Yarışmaya katıl" →
 * "Katılımın alındı", "Geri çek" → "Katılımın geri çekildi"). The server renders the page
 * again afterwards; the API checks every rule.
 */

interface Candidate {
  artwork: ArtworkSummary;
  entered: boolean;
  /** "{title}, {artist}, {technique}", made on the server. */
  alt: string;
}

type EnterError = 'pick' | 'limit' | 'closed' | 'notEligible' | 'generic';

/** Pick one of one's own works, add a few words, send. */
export function EnterCompetition({
  competitionId,
  candidates,
}: {
  competitionId: string;
  candidates: Candidate[];
}) {
  const t = useTranslations('competitions.enter');
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [statement, setStatement] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<EnterError | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!picked) return setError('pick');
    setBusy(true);
    setError(null);
    const res = await api.competitions[':id'].entries.$post({
      param: { id: competitionId },
      json: { artworkId: picked, statement: statement.trim() || null },
    });
    setBusy(false);
    if (res.status === 201) {
      setOpen(false);
      setPicked(null);
      setStatement('');
      toast(t('done'));
      router.refresh();
      return;
    }
    const status: number = res.status;
    const code =
      status >= 400 && status < 500
        ? ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error
            ?.code
        : undefined;
    setError(
      code === 'COMPETITION_ENTRY_LIMIT'
        ? 'limit'
        : code === 'COMPETITION_CLOSED'
          ? 'closed'
          : code === 'COMPETITION_ARTWORK_NOT_ELIGIBLE'
            ? 'notEligible'
            : 'generic',
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="lg">
          {t('button')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('hint')}</DialogDescription>
        </DialogHeader>
        {candidates.length === 0 ? (
          <EmptyState>{t('noCandidates')}</EmptyState>
        ) : (
          <form noValidate className="grid gap-6" onSubmit={(event) => void onSubmit(event)}>
            <ul data-slot="entry-picker" className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {candidates.map(({ artwork, entered, alt }) => {
                const chosen = picked === artwork.id;
                return (
                  <li key={artwork.id}>
                    <button
                      type="button"
                      aria-pressed={chosen}
                      aria-label={t('pickName', { title: artwork.title })}
                      disabled={entered || busy}
                      onClick={() => {
                        setPicked(artwork.id);
                        setError(null);
                      }}
                      className="grid w-full gap-2 rounded-control p-1 text-left focus-visible:focus-ring disabled:opacity-60"
                    >
                      <span
                        className={cn(
                          'relative grid aspect-square place-items-center border bg-titanyum p-[8%] dark:bg-gece-paspartu',
                          chosen ? 'border-foreground ring-2 ring-foreground' : 'border-border',
                        )}
                      >
                        <ArtworkImage
                          image={artwork.image}
                          alt={alt}
                          sizes="(min-width: 640px) 14rem, 42vw"
                          className={artwork.image.aspectRatio >= 1 ? 'w-full' : 'h-full'}
                        />
                        {chosen ? (
                          <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-foreground text-background">
                            <CheckIcon aria-hidden className="size-4" />
                          </span>
                        ) : null}
                      </span>
                      <span className="truncate type-label">{artwork.title}</span>
                      {entered ? (
                        <span className="type-label-info text-muted-foreground">
                          {t('entered')}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-statement`}>{t('statement')}</Label>
              <Textarea
                id={`${id}-statement`}
                maxLength={COMPETITION_STATEMENT_MAX}
                value={statement}
                aria-describedby={`${id}-statement-hint`}
                onChange={(event) => setStatement(event.target.value)}
              />
              <p id={`${id}-statement-hint`} className="type-label-info text-muted-foreground">
                {t('statementHint')}
              </p>
            </div>
            {error ? (
              <p role="alert" className="type-label-info text-destructive">
                {t(`errors.${error}`)}
              </p>
            ) : null}
            <div>
              <Button type="submit" disabled={busy}>
                {busy ? t('sending') : t('submit')}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Withdraws one's own entry while the competition is open. */
export function WithdrawEntry({
  competitionId,
  entryId,
  title,
}: {
  competitionId: string;
  entryId: string;
  title: string;
}) {
  const t = useTranslations('competitions.withdraw');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function withdraw() {
    setBusy(true);
    setFailed(false);
    const res = await api.competitions[':id'].entries[':entryId'].$delete({
      param: { id: competitionId, entryId },
    });
    setBusy(false);
    if (res.ok) {
      toast(t('done'));
      return router.refresh();
    }
    setFailed(true);
  }

  return (
    <div className="grid justify-items-start gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t('name', { title })}
        disabled={busy}
        onClick={() => void withdraw()}
      >
        {busy ? t('busy') : t('button')}
      </Button>
      {failed ? (
        <p role="alert" className="type-label-info text-destructive">
          {t('error')}
        </p>
      ) : null}
    </div>
  );
}
