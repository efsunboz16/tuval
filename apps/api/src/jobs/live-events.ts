import { liveEventJoinPath } from '@tuval/shared';

import { findLiveEventById, listSubmitterTokens } from '../modules/live-events/repository';
import { announceFinished } from '../modules/live-events/results';
import { advanceLiveEvent, advanceOverdueLiveEvents } from '../modules/live-events/run';
import type { PushMessage } from '../modules/push/expo';
import { disableTokens } from '../modules/push/repository';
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

/**
 * `live-event.vote-push`, when the vote starts (ROADMAP 11.4, EVENTS.md §6): a phone in a
 * pocket or with the app in the background is told to vote; a tap opens the event, whose
 * screen shows the vote. Not kept as a notification: it is only true for a few minutes.
 */
export const pushLiveVote: JobHandler<'live-event.vote-push'> = async (deps, data) => {
  const { db, logger, push } = deps;
  if (!push) return;
  const event = await findLiveEventById(db, data.eventId);
  if (event?.status !== 'voting') return;
  const tokens = [...new Set((await listSubmitterTokens(db, event.id)).map((row) => row.token))];
  if (tokens.length === 0) return;
  const messages: PushMessage[] = tokens.map((to) => ({
    to,
    title: event.title,
    body: 'Oylama başladı. Eserlere telefonundan puan ver.',
    data: {
      notificationId: null,
      path: liveEventJoinPath(event.slug).slice(1),
      liveEventId: event.id,
    },
  }));
  const tickets = await push.send(messages);
  const gone = messages.filter((_, index) => {
    const ticket = tickets[index];
    return ticket?.status === 'error' && ticket.gone;
  });
  await disableTokens(
    db,
    gone.map((message) => message.to),
    deps.now?.() ?? new Date(),
  );
  logger.info({ eventId: event.id, sent: messages.length }, 'live-event.vote-push');
};

/** `live-event.finished`, once the podium stands (ROADMAP 11.8): badges, lists, people. */
export const announceLiveFinished: JobHandler<'live-event.finished'> = async (deps, data) => {
  await announceFinished(deps, data.eventId);
};
