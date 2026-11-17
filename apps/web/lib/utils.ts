import { RADIUS, TYPE_ROLES } from '@tuval/tokens';
import { createCn } from 'cn/config';

/**
 * Class merging that knows our tokens, so a later class wins over an earlier one:
 * `cn('type-label', 'type-h3')` keeps `type-h3`, and a `type-*` role replaces any
 * raw size/weight/leading/tracking/family class. Always import cn from here, not
 * from the `cn` package directly.
 */
export const cn = createCn<'type-role'>({
  extend: {
    theme: {
      radius: Object.keys(RADIUS),
    },
    classGroups: {
      'type-role': [{ type: Object.keys(TYPE_ROLES) }],
    },
    conflictingClassGroups: {
      'type-role': ['font-size', 'leading', 'font-weight', 'font-family', 'tracking'],
    },
  },
});
