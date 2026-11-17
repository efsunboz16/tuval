import { getTranslations } from 'next-intl/server';

export const MAIN_CONTENT_ID = 'icerik';

/** First focusable element on every page: jumps past the header to the content. */
export async function SkipLink() {
  const t = await getTranslations('nav');

  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      className="fixed top-2 left-2 z-50 -translate-y-24 rounded-control bg-primary px-4 py-2 type-label text-primary-foreground focus-visible:translate-y-0"
    >
      {t('skipToContent')}
    </a>
  );
}
