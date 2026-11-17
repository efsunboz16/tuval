// Writes theme.css from the TS tokens. Run: pnpm --filter @tuval/tokens generate
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { THEME_CSS_FILE, renderThemeCss } from './css';

const target = fileURLToPath(new URL(`../${THEME_CSS_FILE}`, import.meta.url));
writeFileSync(target, renderThemeCss(), 'utf8');
console.log(`Wrote ${target}`);
