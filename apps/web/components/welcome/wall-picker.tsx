'use client';

import { WALLS, type Wall } from '@tuval/shared';
import { WALL_COLORS } from '@tuval/tokens';
import { useTranslations } from 'next-intl';
import type { UseFormRegisterReturn } from 'react-hook-form';

// Compile-time check that every wall in the schema has a colour token.
const colors: Record<Wall, { hex: string }> = WALL_COLORS;

/** Wall colour as a native radio group: arrow keys, labels and form reset work for free. */
export function WallPicker({ field }: { field: UseFormRegisterReturn<'wall'> }) {
  const t = useTranslations('welcome.wall');

  return (
    <fieldset className="grid gap-3" aria-describedby="wall-hint">
      <legend className="text-sm font-medium">{t('legend')}</legend>
      <p id="wall-hint" className="text-muted-foreground -mt-1 text-sm">
        {t('hint')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {WALLS.map((wall) => (
          <label
            key={wall}
            className="has-checked:border-foreground has-checked:bg-accent has-focus-visible:outline-ring flex cursor-pointer items-center gap-3 rounded-md border p-2 text-sm has-checked:font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
          >
            <input type="radio" value={wall} className="sr-only" {...field} />
            <span
              aria-hidden="true"
              className="size-8 shrink-0 rounded-sm border"
              style={{ backgroundColor: colors[wall].hex }}
            />
            <span>{t(`names.${wall}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
