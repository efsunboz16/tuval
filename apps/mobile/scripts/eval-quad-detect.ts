// Measures the camera's live corner detection (packages/shared/src/camera/quad-detect.ts) on the
// digitizer's evaluation sets, at the size the camera analyses (a 640 px long edge), with
// the digitizer's metric: mean corner distance as a percentage of the photo's diagonal.
// It also writes each set's detections to `device-quads.json`, which the digitizer's
// `v1_suggested` method reads to measure the server refining them (ROADMAP 9.6a).
//
//   node apps/mobile/scripts/eval-quad-detect.ts [set …] [--split a|b] [--params '{…}'] [--no-write]
//   (Node ≥ 22.18 strips the types itself)
//
// Sets default to real-v1, synthetic-v1 and synthetic-v2 under apps/digitizer/eval/data.
// `--split` takes the digitizer's halves (eval/dataset.py `split_of`): parameters are tuned
// on `a`, reported on `b`. `--params` overrides QUAD_PARAMS for a tuning run.
// sharp comes from the API's dependencies: this is a development tool, not app code.

import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { crc32 } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  detectQuad,
  QUAD_PARAMS,
  type QuadParams,
} from '../../../packages/shared/src/camera/quad-detect.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = path.resolve(here, '../../digitizer/eval/data');
const require = createRequire(path.resolve(here, '../../api/package.json'));
/** The few sharp calls used here (its types live with the API, not this app). */
interface SharpImage {
  rotate(): SharpImage;
  metadata(): Promise<{ width?: number; height?: number; orientation?: number }>;
  resize(width: number, height: number): SharpImage;
  ensureAlpha(): SharpImage;
  raw(): SharpImage;
  toBuffer(options: { resolveWithObject: true }): Promise<{
    data: Buffer;
    info: { width: number; height: number };
  }>;
}
const sharp = require('sharp') as (input: string) => SharpImage;

const PREVIEW_LONG_EDGE = 640;
const MISS_ERROR = 10;

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const split = option('--split');
const overrides = option('--params');
const params: QuadParams = {
  ...QUAD_PARAMS,
  ...(overrides ? (JSON.parse(overrides) as Partial<QuadParams>) : {}),
};
const write = !args.includes('--no-write');
const verbose = args.includes('--verbose');
const sets = args.filter((a) => !a.startsWith('--'));

/** eval/dataset.py: a work's photos share a key (`synthetic-0001-2` → `synthetic-0001`). */
const splitOf = (id: string) => (crc32(id.replace(/-\d{1,2}$/, '')) % 2 === 0 ? 'a' : 'b');

interface Label {
  id: string;
  photo: string;
  corners: number[][] | null;
  surface?: string;
  conditions?: Record<string, unknown>;
}

function cornerError(found: readonly number[], truth: number[][], w: number, h: number) {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const t = truth[i] ?? [0, 0];
    sum += Math.hypot((found[2 * i] ?? 0) - (t[0] ?? 0), (found[2 * i + 1] ?? 0) - (t[1] ?? 0));
  }
  return (sum / 4 / Math.hypot(w, h)) * 100;
}

const percentile = (sorted: number[], p: number) =>
  sorted.length ? (sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0) : NaN;

async function evaluate(set: string) {
  const dir = path.join(dataRoot, set);
  if (!existsSync(dir)) {
    console.log(`${set}: not found (${dir})`);
    return;
  }
  const quads: Record<string, number[][] | null> = {};
  const errors: number[] = [];
  let missed = 0;
  let labelled = 0;
  let ms = 0;
  const worst: [number, string][] = [];
  for (const id of readdirSync(dir).sort()) {
    const labelPath = path.join(dir, id, 'label.json');
    if (!existsSync(labelPath)) continue;
    const label = JSON.parse(readFileSync(labelPath, 'utf8')) as Label;
    if (split && splitOf(label.id) !== split) continue;
    const image = sharp(path.join(dir, id, label.photo)).rotate();
    const { width = 0, height = 0 } = await image.metadata().then((m) => {
      // Orientation 5–8 swaps the sides once rotated upright.
      const swap = (m.orientation ?? 1) >= 5;
      return { width: swap ? m.height : m.width, height: swap ? m.width : m.height };
    });
    const scale = PREVIEW_LONG_EDGE / Math.max(width, height);
    const small = await image
      .resize(Math.round(width * scale), Math.round(height * scale))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const started = performance.now();
    const found = detectQuad(
      new Uint8Array(small.data.buffer, small.data.byteOffset, small.data.length),
      small.info.width,
      small.info.height,
      small.info.width * 4,
      'rgba',
      params,
    );
    ms += performance.now() - started;
    const sx = width / small.info.width;
    const sy = height / small.info.height;
    const corners = found
      ? [0, 1, 2, 3].map((i) => [
          Math.round((found.corners[2 * i] ?? 0) * sx * 10) / 10,
          Math.round((found.corners[2 * i + 1] ?? 0) * sy * 10) / 10,
        ])
      : null;
    quads[label.id] = corners;
    if (!label.corners) continue;
    labelled++;
    if (!corners) {
      missed++;
      continue;
    }
    const error = cornerError(corners.flat(), label.corners, width, height);
    errors.push(error);
    worst.push([
      error,
      `${label.id} ${label.surface ?? ''} ${JSON.stringify(label.conditions ?? {})}`,
    ]);
  }
  if (verbose) {
    worst.sort((a, b) => b[0] - a[0]);
    for (const [error, what] of worst.slice(0, 12)) console.log(`  ${error.toFixed(2)}%  ${what}`);
  }
  // A tuning run (other parameters, half a set) must not replace what `v1_suggested` reads.
  if (write && !split && !overrides) {
    writeFileSync(path.join(dir, 'device-quads.json'), JSON.stringify(quads, null, 1) + '\n');
  }
  errors.sort((a, b) => a - b);
  const mean = errors.reduce((a, b) => a + b, 0) / (errors.length || 1);
  // For tuning: a miss counts as a 10 % error, so dropping hard photos does not look better.
  const overall = (errors.reduce((a, b) => a + b, 0) + MISS_ERROR * missed) / (labelled || 1);
  const count = Object.keys(quads).length;
  console.log(
    `${(set + (split ? `/${split}` : '')).padEnd(16)} n=${String(labelled).padStart(3)}  found ${labelled - missed}/${labelled}` +
      `  error mean ${mean.toFixed(2)}%  median ${percentile(errors, 0.5).toFixed(2)}%` +
      `  p90 ${percentile(errors, 0.9).toFixed(2)}%  under 2%: ${errors.filter((e) => e < 2).length}` +
      `  overall ${overall.toFixed(2)}%` +
      `  ${(ms / (count || 1)).toFixed(1)} ms/frame`,
  );
}

for (const set of sets.length ? sets : ['real-v1', 'synthetic-v1', 'synthetic-v2']) {
  await evaluate(set);
}
