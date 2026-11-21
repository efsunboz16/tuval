import { getTranslations } from 'next-intl/server';

/**
 * Where the app comes from. The store links arrive with the first release (ROADMAP 10);
 * until then a development note stands in their place.
 */
export async function AppDownload({ headingLevel = 2 }: { headingLevel?: 2 | 3 }) {
  const t = await getTranslations('appDownload');
  const Heading = `h${headingLevel}` as const;

  return (
    <section
      data-slot="app-download"
      aria-labelledby="app-download-title"
      className="grid gap-2 border-t border-cetvel pt-6"
    >
      <Heading id="app-download-title" className="type-h3">
        {t('title')}
      </Heading>
      <p className="type-body">{t('devNote')}</p>
    </section>
  );
}
