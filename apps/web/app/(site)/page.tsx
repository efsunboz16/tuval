import { connection } from 'next/server';

import { HangMoment } from '@/components/home/hang-moment';
import { HomeSections } from '@/components/home/home-sections';
import { TodayWall } from '@/components/home/today-wall';
import { SmoothScroll } from '@/components/shell/smooth-scroll';
import { loadHome } from '@/lib/home';

/**
 * The home page (DESIGN.md §5.3, ROADMAP 5.3): today's wall, then the magazine, club
 * posts and new artists. Rendered per request from data cached for a minute under the
 * `home` tag (lib/home.ts).
 */
export default async function HomePage() {
  // Request time, never the build: the wall is today's, and the API is not there at build.
  // Between requests the data still comes from the one-minute cache.
  await connection();
  const home = await loadHome();
  return (
    <>
      {/* One of the pages Lenis is allowed on (DESIGN.md §7.2-6). */}
      <SmoothScroll />
      <HangMoment />
      <TodayWall wall={home.wall} />
      <HomeSections home={home} />
    </>
  );
}
