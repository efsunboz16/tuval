import { closeCompetitionsPastDeadline } from '../modules/competitions/service';
import type { JobHandler } from './context';

/**
 * `competitions.sweep-deadlines`, every minute: published competitions whose deadline has
 * passed go to judging (ARCHITECTURE.md §8.6), and those a day from it send their reminders
 * (ROADMAP 6.8). Readers already derive the phase from the
 * dates, so a late run changes nothing they see; running twice is harmless.
 */
export const sweepCompetitionDeadlines: JobHandler<'competitions.sweep-deadlines'> = async (
  deps,
) => {
  const now = deps.now?.() ?? new Date();
  const closed = await closeCompetitionsPastDeadline(deps.db, deps.revalidator, deps.logger, now);
  if (closed.length > 0) {
    deps.logger.info(
      { competitionIds: closed.map((competition) => competition.id) },
      'competitions.sweep-deadlines',
    );
  }
};
