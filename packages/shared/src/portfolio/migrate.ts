import { PORTFOLIO_SCHEMA_VERSION, portfolioDataSchema, type PortfolioData } from './schema';

/**
 * One step per schema change: `migrations[n]` upgrades data from version n to n + 1.
 * Add an entry here (and bump PORTFOLIO_SCHEMA_VERSION) whenever the block schema changes
 * in a way old data does not satisfy. Never edit an existing step.
 */
const migrations: Record<number, (data: unknown) => unknown> = {};

/**
 * Upgrades stored portfolio data to the current schema and validates it.
 * Called when reading a portfolio whose `schemaVersion` may be old.
 * Throws when the data is from a newer version or does not validate.
 */
export function migratePortfolio(
  data: unknown,
  from: number,
  to: number = PORTFOLIO_SCHEMA_VERSION,
): PortfolioData {
  if (!Number.isInteger(from) || from < 1 || from > to || to > PORTFOLIO_SCHEMA_VERSION) {
    throw new RangeError(`Cannot migrate portfolio data from version ${from} to ${to}`);
  }

  let current = data;
  for (let version = from; version < to; version += 1) {
    const step = migrations[version];
    if (!step) throw new Error(`Missing portfolio migration from version ${version}`);
    current = step(current);
  }

  return portfolioDataSchema.parse(current);
}
