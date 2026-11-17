import { createLogger } from '../lib/logger';
import { downloadSeedAssets } from '../seed/assets';
import { SEED_CATALOG } from '../seed/catalog';

// Downloads only the seed artwork files into seed/assets/ (no database needed).
// `pnpm db:seed` runs the same step; this is for fetching them ahead of time.

const logger = createLogger({ level: 'info', pretty: true });
const result = await downloadSeedAssets({ artworks: SEED_CATALOG.artworks, logger });
logger.info(
  { skipped: result.skipped, failed: result.failed },
  `${result.downloaded.length} downloaded, ${result.kept.length} kept`,
);
if (result.failed.length > 0) process.exitCode = 1;
