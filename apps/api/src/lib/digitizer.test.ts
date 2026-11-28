import { describe, expect, it } from 'vitest';

import {
  createDigitizerClient,
  DigitizerError,
  signBody,
  SIGNATURE_HEADER,
  type DigitizeRequest,
} from './digitizer';
import { DIGITIZER_ANSWER } from '../test/digitizer';

const SECRET = 's'.repeat(32);
const NOW = new Date('2026-11-23T10:00:00Z');

const request: DigitizeRequest = {
  artworkId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  frames: ['https://storage.test/private/raw/frame-0.jpg?sig=get'],
  hints: {
    corners: null,
    suggestedCorners: null,
    physicalSize: { h: 42, w: 30 },
    surface: 'paper',
    calibrationCard: false,
    enhance: true,
  },
  output: { putUrl: 'https://storage.test/private/digitized/run-1.jpg?sig=put', maxLongEdge: 4096 },
};

function fakeFetch(status: number, payload: unknown, seen: Request[] = []): typeof fetch {
  return (input, init) => {
    seen.push(new Request(input, init));
    return Promise.resolve(Response.json(payload, { status }));
  };
}

describe('digitizer client', () => {
  it('signs like the digitizer checks (same vector as apps/digitizer/tests)', () => {
    expect(signBody('{"artworkId":"a","issuedAt":"2026-11-23T10:00:00Z"}', SECRET)).toBe(
      '4bca44678eb67fe313c9ba3d004e517a9387c028e7721cb73f96359a62e05caf',
    );
  });

  it('posts a signed body with issuedAt and reads the answer', async () => {
    const seen: Request[] = [];
    const client = createDigitizerClient({
      url: 'http://digitizer.test:8000',
      secret: SECRET,
      fetch: fakeFetch(200, DIGITIZER_ANSWER, seen),
      now: () => NOW,
    });
    const answer = await client.digitize(request);
    expect(answer.quality.issues).toEqual([{ code: 'GLARE', region: [0, 0, 0.2, 0.1] }]);

    const sent = seen[0] as Request;
    expect(sent.url).toBe('http://digitizer.test:8000/v1/digitize');
    const body = await sent.text();
    expect(JSON.parse(body)).toMatchObject({ issuedAt: NOW.toISOString(), frames: request.frames });
    expect(sent.headers.get(SIGNATURE_HEADER)).toBe(signBody(body, SECRET));
  });

  it.each([
    [429, 'RATE_LIMITED', true],
    [502, 'DIGITIZE_FRAME_UNAVAILABLE', true],
    [500, 'INTERNAL_ERROR', true],
    [422, 'DIGITIZE_FRAME_INVALID', false],
    [401, 'UNAUTHORIZED', false],
  ])('a %i %s is retryable: %s', async (status, code, retryable) => {
    const client = createDigitizerClient({
      url: 'http://digitizer.test',
      secret: SECRET,
      fetch: fakeFetch(status, { error: { code, message: 'x', details: {} } }),
    });
    const error = await client.digitize(request).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DigitizerError);
    expect(error).toMatchObject({ retryable, status, code });
  });

  it('treats an unreachable service as retryable and a broken answer as not', async () => {
    const down = createDigitizerClient({
      url: 'http://digitizer.test',
      secret: SECRET,
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    await expect(down.digitize(request)).rejects.toMatchObject({ retryable: true });

    const broken = createDigitizerClient({
      url: 'http://digitizer.test',
      secret: SECRET,
      fetch: fakeFetch(200, { corners: [] }),
    });
    await expect(broken.digitize(request)).rejects.toMatchObject({ retryable: false });
  });
});
