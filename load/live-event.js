/**
 * A live drawing contest under load (ROADMAP 11.7, EVENTS.md §8; how to run it:
 * docs/YUK-TESTI.md). `pnpm --filter @tuval/api load:event prepare` makes the room first.
 *
 * Every participant (one VU each) joins, keeps the live channel (SSE) open and does what
 * it says, as a phone would: sends its work once photos are taken in, scores every other
 * work on its slide, reads its place at the end. The organiser (ROADMAP 11.8) only starts
 * the drawing and ends it; the rest runs by itself: the last work in begins the vote, each work moves on once everyone has scored it
 * (on every tenth one participant holds back, so it runs out its time), and the places
 * come up by the clock. Works are all sent the moment photos open; votes come over the
 * first seconds of a slide (VOTE_WITHIN), or all at once with BURST=1.
 *
 * Phones come as the web's room and as the app's (ROADMAP 11.9). Every room reads the
 * event's page as it opens; APP_SHARE of the phones (half by default) read it as the app
 * does besides: once more after joining, when the camera's sending screen opens, after
 * sending, and once the evening is over. Both keep one stream each and send the same way.
 *
 * Metrics, beyond k6's own:
 *   api_duration          the API's answers (not the storage PUTs)
 *   storage_put_duration  the photo and preview PUTs to storage
 *   state_lag             a message's arrival against the `serverNow` it carries
 *   slide_lag             a new slide's arrival against when it started on the server
 *                         (both leave out a message read just after the VU's own request:
 *                         the extension reads the stream only between callbacks)
 *   votes_taken, submissions_done, request_failures, stream_errors
 *
 * Lags are read on the server's clock: each participant works out the difference from a
 * few reads of the state before it connects (a container's clock is off by a few hundred
 * milliseconds even on the same machine).
 */
import http from 'k6/http';
import sse from 'k6/x/sse';
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';

const RUN_DIR = __ENV.RUN_DIR || '/run';
const API = (__ENV.API_URL || 'http://host.docker.internal:4000') + '/api/v1';
/** Where the presigned storage URLs point, and where this container reaches it. */
const STORAGE_FROM = __ENV.STORAGE_FROM || 'localhost:9000';
const STORAGE_TO = __ENV.STORAGE_TO || 'host.docker.internal:9000';
/**
 * Seconds over which people score a work once it is up: a person looks, then taps.
 * BURST=1 has everyone score the instant it arrives (the hardest case, not a real room).
 */
const VOTE_WITHIN = __ENV.BURST === '1' ? 0 : Number(__ENV.VOTE_WITHIN || 2.5);
/**
 * Seconds over which people come into the lobby (a room fills over minutes, not in one
 * second); BURST=1 has them all join at once.
 */
const JOIN_WITHIN = __ENV.BURST === '1' ? 0 : Number(__ENV.JOIN_WITHIN || 30);
/**
 * On every n-th slide one participant does not score, so the work runs out its own time
 * and the slides that move by the clock are measured too; the others move on as soon as
 * everyone has scored (11.8).
 */
const TIMED_EVERY = Number(__ENV.TIMED_EVERY || 10);
/** The share of phones on the app rather than the browser (0 to 1). */
const APP_SHARE = Math.min(1, Math.max(0, Number(__ENV.APP_SHARE ?? 0.5)));

const run = JSON.parse(open(`${RUN_DIR}/run.json`));
const photos = run.photos.map((photo) => ({
  ...photo,
  rawBytes: open(`${RUN_DIR}/${photo.raw}`, 'b'),
  previewBytes: open(`${RUN_DIR}/${photo.preview}`, 'b'),
}));
const people = run.members.length;
const eventUrl = `${API}/live-events/${run.eventId}`;
const pageUrl = `${API}/live-events/${run.eventSlug}`;

/** Whether participant `index` is on the app: spread evenly, APP_SHARE of them. */
const onApp = (index) => Math.floor((index + 1) * APP_SHARE) > Math.floor(index * APP_SHARE);

const apiDuration = new Trend('api_duration', true);
const putDuration = new Trend('storage_put_duration', true);
const stateLag = new Trend('state_lag', true);
const slideLag = new Trend('slide_lag', true);
const votesTaken = new Counter('votes_taken');
const votesWithheld = new Counter('votes_withheld');
const submissionsDone = new Counter('submissions_done');
const requestFailures = new Counter('request_failures');
const streamErrors = new Counter('stream_errors');
const appPages = new Counter('app_page_reads');

/**
 * Bots in a real event (`load:event prepare --event <slug>`): a person runs the evening
 * from the web and real phones join too (docs/TELEFON-PROVASI.md), so there is no
 * organiser here, and as long as an evening.
 */
const rehearsal = run.organiser === '';

export const options = {
  scenarios: {
    participants: {
      executor: 'per-vu-iterations',
      exec: 'participate',
      vus: people,
      iterations: 1,
      maxDuration: rehearsal ? '3h' : '40m',
    },
    ...(rehearsal
      ? {}
      : {
          organiser: {
            executor: 'per-vu-iterations',
            exec: 'organise',
            vus: 1,
            iterations: 1,
            maxDuration: '40m',
          },
        }),
  },
  // EVENTS.md §8: no errors, 95 % of answers within 500 ms, state within a second.
  thresholds: {
    api_duration: ['p(95)<500'],
    state_lag: ['p(95)<1000'],
    slide_lag: ['p(95)<1000'],
    request_failures: ['count==0'],
    stream_errors: ['count==0'],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

function headersOf(cookie) {
  return { Cookie: cookie, 'Content-Type': 'application/json' };
}

/** A call to the API, timed and checked; the body parsed when there is one. */
function call(method, url, cookie, body, expected, name) {
  const res = http.request(method, url, body === undefined ? null : JSON.stringify(body), {
    headers: headersOf(cookie),
    tags: { name },
  });
  apiDuration.add(res.timings.duration, { name });
  const ok = check(res, { [`${name} ${expected}`]: (r) => r.status === expected });
  if (!ok) {
    requestFailures.add(1, { name });
    console.error(`${name}: ${res.status} ${String(res.body).slice(0, 300)}`);
    return null;
  }
  return res.body ? res.json() : null;
}

/** The event's page, as a room reads it (the app's query refetches it at set moments). */
function readPage(cookie) {
  if (call('GET', pageUrl, cookie, undefined, 200, 'event page')) appPages.add(1);
}

/** A presigned PUT, sent to where storage is reachable from here, signed for its own host. */
function put(upload, bytes, name) {
  const url = upload.url.replace(`//${STORAGE_FROM}`, `//${STORAGE_TO}`);
  const res = http.put(url, bytes, {
    headers: { ...upload.headers, Host: STORAGE_FROM },
    tags: { name },
  });
  putDuration.add(res.timings.duration, { name });
  if (!check(res, { [`${name} 200`]: (r) => r.status === 200 })) {
    requestFailures.add(1, { name });
    console.error(`${name}: ${res.status} ${String(res.body).slice(0, 300)}`);
    return false;
  }
  return true;
}

/** Send the work: the ticket, both files to storage, then done. */
function send(cookie, index) {
  const photo = photos[index % photos.length];
  const ticket = call(
    'POST',
    `${eventUrl}/submissions`,
    cookie,
    { file: photo.file, preview: photo.previewFile, suggestedCorners: null },
    201,
    'submission',
  );
  if (!ticket) return false;
  if (!put(ticket.upload, photo.rawBytes, 'put photo')) return false;
  if (!put(ticket.previewUpload, photo.previewBytes, 'put preview')) return false;
  const done = call(
    'POST',
    `${eventUrl}/submissions/complete`,
    cookie,
    { artworkId: ticket.artworkId },
    200,
    'submission complete',
  );
  if (!done) return false;
  submissionsDone.add(1);
  return true;
}

/**
 * How far the server's clock is ahead of this one (ms), from the quickest of a few reads
 * of the state, NTP's way: its `serverNow` against the middle of the round trip.
 */
function clockOffset(cookie) {
  let best = null;
  for (let i = 0; i < 5; i += 1) {
    const sent = Date.now();
    const state = call('GET', `${eventUrl}/state`, cookie, undefined, 200, 'state');
    const back = Date.now();
    if (state && (best === null || back - sent < best.rtt)) {
      best = { rtt: back - sent, offset: Date.parse(state.serverNow) - (sent + back) / 2 };
    }
  }
  return best ? best.offset : 0;
}

export function participate() {
  const index = exec.scenario.iterationInTest;
  const cookie = run.members[index];
  if (rehearsal) {
    // A real evening: wait for its organiser to open the lobby.
    while (http.post(`${eventUrl}/join`, null, { headers: headersOf(cookie) }).status !== 200) {
      sleep(2);
    }
  } else {
    if (JOIN_WITHIN > 0) sleep(Math.random() * JOIN_WITHIN);
    if (!call('POST', `${eventUrl}/join`, cookie, undefined, 200, 'join')) return;
  }
  const app = onApp(index);
  // The room reads the event as it opens (the web's on its server); the app's event screen
  // reads it once more after joining.
  readPage(cookie);
  if (app) readPage(cookie);
  const offset = clockOffset(cookie);

  let sent = false;
  let lastSlide = null;
  let messages = 0;
  let idleSince = 0;
  const voted = new Set();
  let finished = null;

  const res = sse.open(
    `${eventUrl}/stream`,
    { method: 'GET', headers: { Cookie: cookie }, tags: { name: 'stream' } },
    (client) => {
      client.on('event', (event) => {
        if (!event.data) return;
        // When it came, by the server's clock.
        const received = Date.now() + offset;
        const state = JSON.parse(event.data);
        messages += 1;
        // A message read just as this VU's own request ended may have waited on it (the
        // extension reads the stream only between callbacks): its lag would be ours.
        const waited = Date.now() - idleSince < 5;
        if (!waited) stateLag.add(received - Date.parse(state.serverNow));

        const voting = state.voting;
        if (voting && voting.slideIndex !== lastSlide) {
          // The first message after connecting may come in the middle of a slide.
          if (lastSlide !== null && !voting.done && !waited) {
            slideLag.add(received - Date.parse(voting.slideStartedAt));
          }
          lastSlide = voting.slideIndex;
        }

        if (!sent && state.status === 'submitting') {
          // Every phone at once, the moment the grace opens: the hardest case (§8). The
          // app's sending screen reads the event as it opens, and again once sent.
          if (app) readPage(cookie);
          sent = send(cookie, index);
          if (app && sent) readPage(cookie);
          idleSince = Date.now();
        }

        const slide = voting && !voting.done ? voting.slide : null;
        if (
          state.status === 'voting' &&
          !state.paused &&
          slide &&
          state.viewer.canVote &&
          !state.viewer.ownSlide &&
          !voted.has(slide.submissionId)
        ) {
          voted.add(slide.submissionId);
          if (index === 0 && (voting.slideIndex + 1) % TIMED_EVERY === 0) {
            // This one runs out its time.
            votesWithheld.add(1);
            return;
          }
          // "Voting begins": the first work comes up by the clock, with no message of its
          // own; the phone's screen waits for it, and so does this one.
          const startsIn = Date.parse(voting.slideStartedAt) - (Date.now() + offset);
          if (startsIn > 0) sleep(startsIn / 1000);
          // A person looks before scoring (the stream waits meanwhile: see the lags above).
          if (VOTE_WITHIN > 0) sleep(0.3 + Math.random() * (VOTE_WITHIN - 0.3));
          const score = 1 + Math.floor(Math.random() * 5);
          const vote = call(
            'POST',
            `${eventUrl}/votes`,
            cookie,
            { submissionId: slide.submissionId, score },
            201,
            'vote',
          );
          if (vote) votesTaken.add(1);
          idleSince = Date.now();
        }

        if (state.status === 'finished') {
          finished = state;
          // The app reads the event once more for its archive and lists.
          if (app) readPage(cookie);
          client.close();
        }
      });
      client.on('error', (e) => {
        streamErrors.add(1);
        console.error(`stream ${index}: ${e.error()}`);
      });
    },
  );

  check(res, { 'stream 200': (r) => r && r.status === 200 });
  check(finished, {
    'saw the end': (s) => s !== null,
    'got its place': (s) => s !== null && s.results !== null && s.results.mine !== null,
  });
  if (finished === null) console.error(`participant ${index}: left after ${messages} messages`);
}

/** The state as the organiser sees it. */
function stateNow() {
  return call('GET', `${eventUrl}/state`, run.organiser, undefined, 200, 'state');
}

/** Polls until `ready(state)` every `every` seconds, or fails after `seconds`. */
function waitFor(ready, seconds, what, every = 0.25) {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const state = stateNow();
    if (state && ready(state)) return state;
    if (Date.now() > until) fail(`timed out waiting for ${what}`);
    sleep(every);
  }
}

function act(path, body, name) {
  return call('POST', `${eventUrl}/${path}`, run.organiser, body, 200, name);
}

export function organise() {
  waitFor((s) => s.participantCount === people, 120, 'everyone to join');
  // A moment for every stream to open before anything happens.
  sleep(3);
  act('start-drawing', undefined, 'start drawing');
  sleep(5);
  // The drawing ends; everyone sends at once. The last work in begins the vote (11.8).
  act('end-drawing', undefined, 'end drawing');
  // From here the evening runs by itself: works move on once scored by all (or with their
  // time), the places come up by the clock, then the podium.
  // Looking on as the organiser's screen would without its stream: every two seconds.
  waitFor((s) => s.status === 'finished', 60 * 60, 'the podium', 2);
}
