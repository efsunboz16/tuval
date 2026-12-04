'use client';

import {
  BRAND,
  UPLOAD_SESSION_POLL_MS,
  type ArtworkStatus,
  type UploadSession,
} from '@tuval/shared';
import { PlusIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { isMobileBrowser } from '@/lib/device';
import { cn } from '@/lib/utils';

/**
 * "Eser ekle" (ROADMAP 7.2, 12.1, ARCHITECTURE.md §8.2, DESIGN.md §5.3). Two ways: from this
 * device, in the browser (`/panel/eser-ekle`, first), or with the phone's app. For the app
 * the dialog opens an upload session, shows its link as a QR code (on a phone, as an
 * "Uygulamada aç" button), counts down its time and follows it every two seconds: waiting →
 * connected → n works processing → n ready. Closing it while no phone has claimed the code
 * cancels the session, so the code stops working.
 *
 * One dialog for the whole site, in the root layout: the buttons only open it. As works get
 * ready the page behind it refreshes, and a button inside the page's content (an empty
 * state) may go away with it; the dialog must not.
 */

const OpenContext = createContext<((from: HTMLElement) => void) | null>(null);

export function AddArtworkProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const show = useCallback((from: HTMLElement) => {
    opener.current = from;
    setOpen(true);
  }, []);

  return (
    <OpenContext value={show}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          data-slot="add-artwork-dialog"
          onCloseAutoFocus={(event) => {
            // Back to the button that opened it, if the refreshed page still has it.
            event.preventDefault();
            if (opener.current?.isConnected) opener.current.focus();
          }}
        >
          {/* Mounted while open: it starts at the choice every time. */}
          <AddArtworkChoice onLeave={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </OpenContext>
  );
}

export function AddArtworkButton({
  variant = 'default',
  compact = false,
  className,
}: {
  variant?: 'default' | 'outline' | 'ghost' | 'secondary';
  /** Icon only below 1024 px (the header). */
  compact?: boolean;
  className?: string;
}) {
  const t = useTranslations('addArtwork');
  const show = use(OpenContext);
  if (!show) throw new Error('AddArtworkButton needs <AddArtworkProvider> above it');

  return (
    <Button
      variant={variant}
      aria-haspopup="dialog"
      className={cn(compact && 'max-lg:size-10 max-lg:px-0', className)}
      onClick={(event) => show(event.currentTarget)}
    >
      <PlusIcon aria-hidden="true" />
      <span className={cn(compact && 'max-lg:sr-only')}>{t('open')}</span>
    </Button>
  );
}

/** Where to add from: this device (a link to the page) or the phone's app (the QR code). */
function AddArtworkChoice({ onLeave }: { onLeave: () => void }) {
  const t = useTranslations('addArtwork');
  const [app, setApp] = useState(false);

  // Mounting the panel opens the session; going back closes it.
  if (app) return <AddArtworkPanel onBack={() => setApp(false)} />;

  const option =
    'grid gap-1 rounded-control border p-4 text-left hover:border-foreground focus-visible:focus-ring';
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{t('description')}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3">
        <Link href="/panel/eser-ekle" className={option} onClick={onLeave}>
          <span className="type-label">{t('here')}</span>
          <span className="text-muted-foreground type-label-info">{t('hereHint')}</span>
        </Link>
        <button type="button" className={option} onClick={() => setApp(true)}>
          <span className="type-label">{t('app')}</span>
          <span className="text-muted-foreground type-label-info">
            {t('appHint', { brand: BRAND.name })}
          </span>
        </button>
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">{t('close')}</Button>
        </DialogClose>
      </DialogFooter>
    </>
  );
}

type Problem = 'suspended' | 'rateLimited' | 'failed';

type Phase =
  | { kind: 'opening' }
  | { kind: 'error'; problem: Problem }
  | { kind: 'live'; qrUrl: string; qrSrc: string; session: UploadSession };

const problemOf = (status: number | undefined): Problem =>
  status === 403 ? 'suspended' : status === 429 ? 'rateLimited' : 'failed';

const ENDED = new Set<UploadSession['status']>(['expired', 'cancelled']);
const SETTLED_WORK = new Set<ArtworkStatus>(['ready', 'failed']);

/** Nothing more will change: the session ended, or it was completed and its works are done. */
const settled = (session: UploadSession) =>
  ENDED.has(session.status) ||
  (session.status === 'completed' && session.artworks.every((w) => SETTLED_WORK.has(w.status)));

/** The QR code as an SVG data URL; dark on white whatever the theme, so phones read it. */
async function qrDataUrl(url: string): Promise<string> {
  // Loaded on first use: the dialog is on every page, the encoder needed only when it opens.
  const { default: QRCode } = await import('qrcode');
  const svg = await QRCode.toString(url, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    color: { dark: '#1b1b1b', light: '#ffffff' },
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function cancel(id: string) {
  // keepalive: the request survives the page being left with the dialog open.
  void api['upload-sessions'][':id']
    .$delete({ param: { id } }, { init: { keepalive: true } })
    .catch(() => undefined);
}

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function AddArtworkPanel({ onBack }: { onBack: () => void }) {
  const t = useTranslations('addArtwork');
  const title = useRef<HTMLHeadingElement>(null);
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: 'opening' });
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // Mounted only once the dialog is opened, so this runs in the browser.
  const [mobile] = useState(isMobileBrowser);

  // One session per attempt: open it, follow it, cancel it on the way out if unclaimed.
  useEffect(() => {
    let live = true;
    let id: string | null = null;
    let status: UploadSession['status'] = 'pending';
    let ready = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      timer = setTimeout(() => void poll(), UPLOAD_SESSION_POLL_MS);
    };

    async function poll() {
      if (!live || !id) return;
      // A hidden tab waits; the next visible tick catches up.
      if (!document.hidden) {
        const res = await api['upload-sessions'][':id'].$get({ param: { id } }).catch(() => null);
        if (!live) return;
        if (res?.ok) {
          const session = await res.json();
          if (!live) return;
          status = session.status;
          setPhase((phase) => (phase.kind === 'live' ? { ...phase, session } : phase));
          const readyNow = session.artworks.filter((work) => work.status === 'ready').length;
          if (readyNow > ready) {
            ready = readyNow;
            // The new works appear on the page behind the dialog.
            router.refresh();
          }
          if (settled(session)) return;
        }
      }
      next();
    }

    async function open() {
      const res = await api['upload-sessions'].$post().catch(() => null);
      if (!res?.ok) {
        if (live) setPhase({ kind: 'error', problem: problemOf(res?.status) });
        return;
      }
      const created = await res.json();
      if (!live) return cancel(created.id);
      id = created.id;
      const qrSrc = await qrDataUrl(created.qrUrl).catch(() => null);
      if (!live) return;
      if (!qrSrc) return setPhase({ kind: 'error', problem: 'failed' });
      setNow(Date.now());
      setPhase({
        kind: 'live',
        qrUrl: created.qrUrl,
        qrSrc,
        session: {
          id: created.id,
          status: 'pending',
          expiresAt: created.expiresAt,
          claimedAt: null,
          completedAt: null,
          artworks: [],
        },
      });
      next();
    }

    void open();
    return () => {
      live = false;
      clearTimeout(timer);
      if (id && status === 'pending') cancel(id);
    };
  }, [attempt, router]);

  const pending = phase.kind === 'live' && phase.session.status === 'pending';
  const expiresAt = phase.kind === 'live' ? Date.parse(phase.session.expiresAt) : 0;
  const counting = pending && expiresAt > now;

  // The countdown ticks only while the code is waiting to be read.
  useEffect(() => {
    if (!counting) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [counting]);

  // The button that led here is gone: the focus goes to the title.
  useEffect(() => title.current?.focus(), []);

  function retry() {
    setPhase({ kind: 'opening' });
    setAttempt((n) => n + 1);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle ref={title} tabIndex={-1} className="outline-none">
          {t('title')}
        </DialogTitle>
        <DialogDescription>{t('appDescription')}</DialogDescription>
      </DialogHeader>

      {phase.kind === 'opening' ? (
        <Skeleton className="mx-auto size-56 rounded-none" />
      ) : phase.kind === 'error' ? (
        <div className="grid justify-items-start gap-3">
          <p role="alert">{t(`problem.${phase.problem}`)}</p>
          {phase.problem === 'suspended' ? null : (
            <Button variant="outline" onClick={retry}>
              {t('retry')}
            </Button>
          )}
        </div>
      ) : (
        <SessionView
          qrUrl={phase.qrUrl}
          qrSrc={phase.qrSrc}
          session={phase.session}
          mobile={mobile}
          remaining={counting ? expiresAt - now : null}
          expired={ENDED.has(phase.session.status) || (pending && !counting)}
          onRetry={retry}
        />
      )}

      <DialogFooter>
        <Button variant="ghost" onClick={onBack}>
          {t('back')}
        </Button>
        <Button asChild variant="outline">
          <Link href="/uygulama">{t('getApp')}</Link>
        </Button>
        <DialogClose asChild>
          <Button>{t('close')}</Button>
        </DialogClose>
      </DialogFooter>
    </>
  );
}

function SessionView({
  qrUrl,
  qrSrc,
  session,
  mobile,
  remaining,
  expired,
  onRetry,
}: {
  qrUrl: string;
  qrSrc: string;
  session: UploadSession;
  mobile: boolean;
  /** Milliseconds left on an unread code; null once it is read or gone. */
  remaining: number | null;
  expired: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('addArtwork');
  const waiting = session.status === 'pending' && !expired;
  const works = session.artworks;
  const count = (statuses: ArtworkStatus[]) =>
    works.filter((work) => statuses.includes(work.status)).length;
  const processing = count(['draft', 'uploading', 'processing']);
  const ready = count(['ready']);
  const failed = count(['failed']);

  const status = expired
    ? t('status.expired')
    : waiting
      ? t('status.waiting')
      : works.length === 0
        ? t('status.connected')
        : [
            processing > 0 ? t('status.processing', { count: processing }) : null,
            ready > 0 ? t('status.ready', { count: ready }) : null,
            failed > 0 ? t('status.failed', { count: failed }) : null,
          ]
            .filter(Boolean)
            .join(' · ');

  return (
    <div className="grid gap-5">
      {waiting ? (
        mobile ? (
          <div className="grid gap-3">
            <p>{t('mobileHint', { brand: BRAND.name })}</p>
            <Button asChild size="lg" className="justify-self-start">
              <a href={qrUrl}>{t('openInApp')}</a>
            </Button>
          </div>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL */}
            <img
              src={qrSrc}
              alt={t('qrAlt')}
              width={224}
              height={224}
              className="mx-auto size-56 border border-cetvel"
            />
            <ol className="grid gap-1.5">
              {[t('steps.open', { brand: BRAND.name }), t('steps.connect'), t('steps.shoot')].map(
                (step, index) => (
                  <li key={step} className="grid grid-cols-[1.25rem_1fr] gap-2">
                    {/* The list itself says the order; the digit is for the eye. */}
                    <span aria-hidden="true" className="tabular-nums text-muted-foreground">
                      {index + 1}.
                    </span>
                    <span>{step}</span>
                  </li>
                ),
              )}
            </ol>
          </>
        )
      ) : null}

      {remaining === null ? null : (
        <p role="timer" className="text-muted-foreground type-label-info">
          {t.rich('countdown', {
            time: () => <time className="tabular-nums text-foreground">{clock(remaining)}</time>,
          })}
        </p>
      )}

      <p role="status" className="flex items-center gap-2 type-label">
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full',
            expired ? 'bg-muted-foreground' : waiting ? 'bg-kadmiyum' : 'bg-primary',
          )}
        />
        {status}
      </p>

      {works.length > 0 ? (
        <ul className="grid gap-1 border-t border-cetvel pt-3" aria-label={t('worksLabel')}>
          {works.map((work) => (
            <li key={work.id} className="flex justify-between gap-4">
              <span className="truncate">{work.title}</span>
              <span className="shrink-0 text-muted-foreground type-label-info">
                {t(`work.${work.status}`)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {ready > 0 ? (
        <Link href="/panel/eserler" className="underline underline-offset-4">
          {t('seeWorks')}
        </Link>
      ) : null}

      {expired ? (
        <Button variant="outline" className="justify-self-start" onClick={onRetry}>
          {t('newCode')}
        </Button>
      ) : null}
    </div>
  );
}
