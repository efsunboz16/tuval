import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { artworks, liveEvents, liveEventSubmissions } from '../db/schema';
import type { Actor } from '../lib/session';
import { joinLiveEvent } from '../modules/live-events/service';
import { createPerson, createTestClub, randomWord } from './clubs';

/** A participant's work, as the event's submissions table keeps it (private, ready). */
export async function addLiveWork(db: Db, eventId: string, person: Actor, at: Date) {
  const title = `Eser ${randomWord()}`;
  const [artwork] = await db
    .insert(artworks)
    .values({
      ownerId: person.userId,
      title,
      slug: `${title.toLowerCase().replace(' ', '-')}-k3f9`,
      medium: 'diger',
      visibility: 'private',
      status: 'ready',
      position: 'a0',
      aspectRatio: 0.75,
      searchText: title.toLowerCase(),
      liveEventId: eventId,
    })
    .returning();
  if (!artwork) throw new Error('artwork insert failed');
  const [work] = await db
    .insert(liveEventSubmissions)
    .values({
      eventId,
      userId: person.userId,
      artworkId: artwork.id,
      submittedAt: at,
      previewKey: `raw/${artwork.id}/preview.jpg`,
    })
    .returning();
  if (!work) throw new Error('submission insert failed');
  return work;
}

/**
 * A drawing over and its photos closed an hour ago: `size` members joined and each sent a
 * work, a minute apart; `watcher` joined without one; `member` is in the club only.
 */
export async function closedLiveEvent(db: Db, size: number) {
  const owner = await createPerson(db);
  const people: Actor[] = [];
  for (let i = 0; i < size; i += 1) people.push(await createPerson(db));
  const watcher = await createPerson(db);
  const member = await createPerson(db);
  const club = await createTestClub(db, owner, {
    members: [...people, watcher, member].map((actor) => ({ actor, role: 'member' as const })),
  });
  const [event] = await db
    .insert(liveEvents)
    .values({
      clubId: club.id,
      type: 'live_drawing',
      title: 'Akşam çizimi',
      slug: `aksam-cizimi-${randomWord()}`,
      status: 'lobby',
      scheduledAt: new Date(),
      settings: {
        type: 'live_drawing',
        drawMinutes: 45,
        submitGraceSeconds: 120,
        slideSeconds: 30,
        anonymousVoting: true,
      },
    })
    .returning();
  if (!event) throw new Error('live event insert failed');
  for (const person of [...people, watcher]) await joinLiveEvent(db, person, event.id);
  const t0 = new Date(Date.now() - 2 * 60 * 60_000);
  await db
    .update(liveEvents)
    .set({
      status: 'closed',
      drawingStartedAt: t0,
      drawingEndsAt: new Date(t0.getTime() + 45 * 60_000),
      submitClosesAt: new Date(t0.getTime() + 47 * 60_000),
    })
    .where(eq(liveEvents.id, event.id));
  const works = [];
  for (const [i, person] of people.entries()) {
    works.push(await addLiveWork(db, event.id, person, new Date(t0.getTime() + (40 + i) * 60_000)));
  }
  return { event, owner, people, watcher, member, works, club };
}
