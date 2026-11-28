import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { PrintButton } from '@/components/calibration/print-button';

// The card is drawn by the digitizer from the layout it reads (apps/digitizer/pipeline/card.py,
// `uv run python -m eval.print_card`); its real size is 120 × 80 mm.
const CARD_SRC = '/kalibrasyon-karti.svg';
const STEPS = ['print', 'cut', 'place', 'checker'] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('calibrationCard');
  return { title: t('title') };
}

// /kalibrasyon-karti: the printable grey card (ROADMAP 9.6c, DIGITIZATION.md §3.8). The app's
// tips screen links here; printing gives two cards on an A4 sheet, at their real size.
export default async function CalibrationCardPage() {
  const t = await getTranslations('calibrationCard');

  return (
    <div className="mx-auto grid w-full max-w-xl content-start gap-6 px-(--page-margin) py-12 lg:py-16">
      <h1 className="type-h2">{t('title')}</h1>
      <p className="type-body">{t('lead')}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed SVG, not an artwork */}
      <img
        src={CARD_SRC}
        alt={t('alt')}
        width={480}
        height={320}
        className="h-auto w-full max-w-[120mm] border border-border"
      />
      <h2 className="type-h3">{t('howTitle')}</h2>
      <ol className="grid list-decimal gap-3 pl-5 type-body">
        {STEPS.map((step) => (
          <li key={step}>{t(`steps.${step}`)}</li>
        ))}
      </ol>
      <PrintButton label={t('print')} />
      <p>
        <Link href="/uygulama" className="underline underline-offset-4">
          {t('app')}
        </Link>
      </p>
      {/* Printed instead of the page: two cards at their real size. */}
      <div data-print-only className="hidden print:grid print:gap-[10mm]">
        {/* eslint-disable-next-line @next/next/no-img-element -- printed at its real size */}
        <img src={CARD_SRC} alt="" className="h-[80mm] w-[120mm]" />
        {/* eslint-disable-next-line @next/next/no-img-element -- printed at its real size */}
        <img src={CARD_SRC} alt="" className="h-[80mm] w-[120mm]" />
      </div>
    </div>
  );
}
