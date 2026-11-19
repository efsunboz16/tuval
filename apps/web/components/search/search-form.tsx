import { SEARCH_QUERY_MAX } from '@tuval/shared';
import { SearchIcon } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SEARCH_PATH, type SearchTab } from '@/lib/search';

/**
 * The search page's field: a plain GET form, so it works before (and without) the
 * script. The chosen tab is kept when searching again.
 */
export async function SearchForm({ text, tab }: { text: string; tab: SearchTab | null }) {
  const t = await getTranslations('search');
  return (
    <form action={SEARCH_PATH} method="get" role="search" className="flex gap-2">
      <label htmlFor="search-q" className="sr-only">
        {t('label')}
      </label>
      <Input
        id="search-q"
        name="q"
        type="search"
        defaultValue={text}
        placeholder={t('placeholder')}
        maxLength={SEARCH_QUERY_MAX}
        autoComplete="off"
        enterKeyHint="search"
        className="h-12 max-w-[36rem] type-title"
      />
      {tab ? <input type="hidden" name="tur" value={tab} /> : null}
      <Button type="submit" size="lg">
        <SearchIcon />
        <span className="max-sm:sr-only">{t('submit')}</span>
      </Button>
    </form>
  );
}
