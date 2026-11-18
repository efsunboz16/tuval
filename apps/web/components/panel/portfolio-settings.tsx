'use client';

import {
  HANGINGS,
  LABEL_STYLES,
  type Hanging,
  type LabelStyle,
  type PortfolioBlock,
  type PortfolioData,
  type Wall,
} from '@tuval/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { WallPicker } from '@/components/welcome/wall-picker';
import { api } from '@/lib/api';
import { portfolioPreviewUrl } from '@/lib/portfolio-preview';
import { cn } from '@/lib/utils';

import { moveItem, SortableList } from './sortable-list';

/**
 * /panel/portfolyo (ROADMAP 4.8): the page settings (wall, hanging, label style) and the
 * blocks (shown or hidden, in order), with a live preview of the unsaved state. Saving
 * replaces the stored data; the public page renders it on its next request.
 */

interface RootValues {
  wall: Wall;
  hanging: Hanging;
  label: LabelStyle;
}

/** Waits until `value` has stopped changing for `ms`. */
function useDebounced<Value>(value: Value, ms: number): Value {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

type Status =
  | { kind: 'idle' | 'saving' | 'saved' }
  | { kind: 'error'; error: 'tooManyRequests' | 'artworkUnavailable' | 'generic' };

export function PortfolioSettings({
  initial,
  portfolioHref,
}: {
  initial: PortfolioData;
  portfolioHref: string;
}) {
  const t = useTranslations('panelPortfolio');
  const id = useId();
  const { register, control } = useForm<RootValues>({ defaultValues: initial.root.props });
  const root = useWatch({ control }) as RootValues;
  const [blocks, setBlocks] = useState<PortfolioBlock[]>(initial.content);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const data: PortfolioData = {
    root: { props: { ...initial.root.props, ...root } },
    content: blocks,
  };
  const previewSrc = useDebounced(portfolioPreviewUrl(data), 400);

  function setHidden(blockId: string, hidden: boolean) {
    setBlocks((current) =>
      current.map((block) =>
        block.props.id === blockId
          ? ({ ...block, props: { ...block.props, hidden } } as PortfolioBlock)
          : block,
      ),
    );
  }

  async function save() {
    setStatus({ kind: 'saving' });
    const res = await api.me.portfolio.$put({ json: data });
    if (res.ok) return setStatus({ kind: 'saved' });
    // Read the status as a plain number: the typed client only knows the documented ones.
    const code: number = res.status;
    if (code === 429) return setStatus({ kind: 'error', error: 'tooManyRequests' });
    const body = await res.json().catch(() => null);
    const errorCode = body && 'error' in body ? body.error.code : null;
    setStatus({
      kind: 'error',
      error: errorCode === 'PORTFOLIO_ARTWORK_UNAVAILABLE' ? 'artworkUnavailable' : 'generic',
    });
  }

  const blockLabel = (block: PortfolioBlock) => t(`blocks.types.${block.type}`);

  return (
    <div className="grid gap-10">
      <form
        noValidate
        className="grid gap-8"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        onChange={() => setStatus({ kind: 'idle' })}
      >
        <WallPicker field={register('wall')} />

        <ChoiceGroup
          legend={t('hanging.legend')}
          hint={t('hanging.hint')}
          options={HANGINGS.map((value) => ({
            value,
            label: t(`hanging.options.${value}.label`),
            hint: t(`hanging.options.${value}.hint`),
          }))}
          field={register('hanging')}
        />

        <ChoiceGroup
          legend={t('label.legend')}
          hint={t('label.hint')}
          options={LABEL_STYLES.map((value) => ({
            value,
            label: t(`label.options.${value}.label`),
            hint: t(`label.options.${value}.hint`),
          }))}
          field={register('label')}
        />

        <fieldset className="grid gap-3">
          <legend className="type-label">{t('blocks.legend')}</legend>
          <p className="text-muted-foreground -mt-1 type-label-info">{t('blocks.hint')}</p>
          <SortableList
            label={t('blocks.legend')}
            items={blocks}
            getId={(block) => block.props.id}
            getLabel={blockLabel}
            onMove={(from, to) => {
              if (to < 0 || to >= blocks.length) return;
              setBlocks((current) => moveItem(current, from, to));
              setStatus({ kind: 'idle' });
            }}
            renderItem={(block) => {
              const switchId = `${id}-${block.props.id}`;
              return (
                <div className="flex items-center gap-3">
                  <Switch
                    id={switchId}
                    checked={block.props.hidden !== true}
                    onCheckedChange={(shown) => {
                      setHidden(block.props.id, !shown);
                      setStatus({ kind: 'idle' });
                    }}
                    aria-describedby={`${switchId}-state`}
                  />
                  <div className="grid min-w-0 gap-0.5">
                    <label htmlFor={switchId} className="cursor-pointer type-label">
                      {blockLabel(block)}
                    </label>
                    <span
                      id={`${switchId}-state`}
                      className="truncate text-muted-foreground type-label-info"
                    >
                      {block.props.hidden === true
                        ? t('blocks.hidden')
                        : block.type === 'Text' && block.props.body
                          ? block.props.body
                          : t('blocks.shown')}
                    </span>
                  </div>
                </div>
              );
            }}
          />
        </fieldset>

        <div className="grid gap-3">
          <div aria-live="polite" className="empty:hidden">
            {status.kind === 'saved' ? (
              <FormMessage tone="success">
                {t.rich('saved', {
                  link: (chunks) => (
                    <Link href={portfolioHref} className="underline underline-offset-4">
                      {chunks}
                    </Link>
                  ),
                })}
              </FormMessage>
            ) : null}
            {status.kind === 'error' ? (
              <FormMessage tone="error">{t(`errors.${status.error}`)}</FormMessage>
            ) : null}
          </div>
          <div>
            <Button type="submit" disabled={status.kind === 'saving'}>
              {status.kind === 'saving' ? t('saving') : t('save')}
            </Button>
          </div>
        </div>
      </form>

      <PreviewFrame src={previewSrc} />
    </div>
  );
}

function ChoiceGroup<Value extends string>({
  legend,
  hint,
  options,
  field,
}: {
  legend: string;
  hint: string;
  options: { value: Value; label: string; hint: string }[];
  field: ReturnType<ReturnType<typeof useForm<RootValues>>['register']>;
}) {
  const hintId = useId();
  return (
    <fieldset className="grid gap-3" aria-describedby={hintId}>
      <legend className="type-label">{legend}</legend>
      <p id={hintId} className="text-muted-foreground -mt-1 type-label-info">
        {hint}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="has-checked:border-foreground has-checked:bg-accent has-focus-visible:focus-ring flex cursor-pointer items-start gap-3 rounded-control border p-3"
          >
            <input type="radio" value={option.value} className="sr-only" {...field} />
            <span className="grid gap-0.5">
              <span className="type-label">{option.label}</span>
              <span className="text-muted-foreground type-label-info">{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const PREVIEW_WIDTHS = { desktop: 1280, phone: 360 } as const;
type Device = keyof typeof PREVIEW_WIDTHS;
/** The frame shows this much of the page, scaled to the column. */
const PREVIEW_HEIGHT = { desktop: 900, phone: 720 } as const;

/**
 * The preview page in a frame at a real viewport width (so breakpoints behave as on the
 * live page), scaled down to fit the column. Inert: it is a picture of the page, not a
 * second place to click around; the settings above are what changes it.
 */
function PreviewFrame({ src }: { src: string }) {
  const t = useTranslations('panelPortfolio.preview');
  const [device, setDevice] = useState<Device>('desktop');
  const box = useRef<HTMLDivElement>(null);
  const [columnWidth, setColumnWidth] = useState(0);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setColumnWidth(entry?.contentRect.width ?? 0));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const width = PREVIEW_WIDTHS[device];
  const height = PREVIEW_HEIGHT[device];
  const scale = columnWidth > 0 ? Math.min(1, columnWidth / width) : 0;

  return (
    <section aria-labelledby="preview-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="preview-heading" className="type-h4">
          {t('heading')}
        </h2>
        <div role="group" aria-label={t('device')} className="flex gap-1">
          {(Object.keys(PREVIEW_WIDTHS) as Device[]).map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={device === option ? 'default' : 'outline'}
              aria-pressed={device === option}
              onClick={() => setDevice(option)}
            >
              {t(option)}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-muted-foreground type-label-info">{t('hint')}</p>
      <div ref={box} className="w-full">
        <div
          className={cn('mx-auto overflow-hidden border bg-muted', scale === 0 && 'invisible')}
          style={{ width: width * scale, height: height * scale }}
        >
          <iframe
            data-slot="portfolio-preview"
            title={t('frameTitle')}
            src={src}
            inert
            className="origin-top-left border-0"
            style={{ width, height, transform: `scale(${scale})` }}
          />
        </div>
      </div>
    </section>
  );
}
