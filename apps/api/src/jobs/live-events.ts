import { advanceLiveEvent, advanceOverdueLiveEvents } from '../modules/live-events/run';
import type { JobHandler } from './context';

/**
 * `live-event.advance`, sent for the moment a live event moves on by itself (ROADMAP 11.2):
 * a drawing's end, a grace's end. Sent again whenever the time changes; a job that comes
 * early, late or twice only writes down what the clock says.
 */
export const advanceLiveEventJob: JobHandler<'live-event.advance'> = async (deps, data) => {
  await advanceLiveEvent(deps.db, deps.jobs, data.eventId, deps.now?.() ?? new Date());
};

/** `live-events.sweep`, every minute: the events a lost advance left behind. */
export const sweepLiveEvents: JobHandler<'live-events.sweep'> = async (deps) => {
  const ids = await advanceOverdueLiveEvents(deps.db, deps.jobs, deps.now?.() ?? new Date());
  if (ids.length > 0) deps.logger.info({ eventIds: ids }, 'live-events.sweep');
};
