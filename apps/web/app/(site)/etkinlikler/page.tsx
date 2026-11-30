import { redirect } from 'next/navigation';

import { COMPETITIONS_PATH } from '@/lib/competition-paths';

/** Live events are listed under the competitions (EVENTS.md §4); this address leads there. */
export default function LiveEventsPage() {
  redirect(`${COMPETITIONS_PATH}#etkinlikler`);
}
