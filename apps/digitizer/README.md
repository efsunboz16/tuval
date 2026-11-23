# Digitizer

The Python side of digitization ([docs/DIGITIZATION.md](../../docs/DIGITIZATION.md)):

- `app/`: the HTTP service the API calls (ROADMAP 9.2).
- `pipeline/`: the classic pipeline (ROADMAP 9.3), one module per stage. Each stage reads
  its settings from `pipeline/params/<version>.json`, and every result records what each
  stage did.

  | Stage | Module     | What it does                                                                             |
  | ----- | ---------- | ---------------------------------------------------------------------------------------- |
  | S0    | `ingest`   | Decode and turn the photo upright                                                        |
  | S1    | `detect`   | Find the work's edge                                                                     |
  | S2    | `geometry` | Perspective correction; aspect ratio from the typed size, then the camera, then the quad |
  | S3    | `light`    | Flatten uneven light, read from the wall around the work                                 |
  | S4    | `colour`   | White balance from a paper edge or a wall that could be white                            |
  | S6    | `detail`   | Light denoising and halo-free sharpening                                                 |
  | S7    | `output`   | JPEG with an sRGB profile                                                                |
  | S8    | `quality`  | Score and issue codes                                                                    |

- `eval/`: the measurement setup (9.1). Every pipeline change is judged by its reports.

## Setup

Python 3.12 and [uv](https://docs.astral.sh/uv/) (`pip install uv`). Then:

```bash
cd apps/digitizer
uv sync                 # numpy, OpenCV (headless), scikit-image, colour-science, pytest, ruff
uv sync --extra lpips   # optional: LPIPS (PyTorch CPU, ~250 MB, AlexNet weights on first use)
```

`pnpm lint` and `pnpm test` at the repo root also run this package through uv.

## Service

```bash
pnpm --filter @tuval/digitizer dev   # also started by `pnpm dev`; reads the root .env
```

It needs two settings in the root `.env`:

- `DIGITIZER_SECRET`: at least 32 characters, shared with the API.
- `DIGITIZER_STORAGE_HOSTS`: the object storage host, `localhost:9000` in development.

Without them the service refuses to start.

`POST /v1/digitize` follows the contract in DIGITIZATION.md §5, with one addition: the body
carries `issuedAt`.

- **Signature.** `X-Signature` is `hex(HMAC-SHA256(raw body, DIGITIZER_SECRET))`. It is
  checked before the body is parsed.
- **Freshness.** A request older than 5 minutes, or more than 1 minute in the future, is
  refused, so a captured request cannot be replayed.
- **Storage only.** Frames and the result go only to and from presigned URLs on
  `DIGITIZER_STORAGE_HOSTS`. Redirects are not followed and a frame is at most 40 MB.
- **Busy.** One job runs at a time (`DIGITIZER_CONCURRENCY`). A second request gets `429`
  with `Retry-After`, and the job queue retries it.
- **Errors** use the project's shape and the codes in `packages/shared/src/errors.ts`.
- **The presigned PUT** must be signed for `Content-Type: image/jpeg` and must not fix the
  length, because the result's size is not known in advance.

`GET /health` answers `{"status": "ok", "pipelineVersion": …}`.

For production, build the image with `docker build -t tuval-digitizer apps/digitizer`. It
runs uvicorn on port 8000 as a non-root user and has a health check. In development the
service runs on the host: the presigned URLs point at `localhost:9000`, which a container
cannot reach.

## Datasets (`eval/data/`, not in git)

Each sample has its own folder: `photo.jpg`, an optional `reference.png` and a `label.json`
with corners, size, surface and conditions. The format is described in `eval/dataset.py`.

- **synthetic-v1**: the public-domain seed images (`seed/assets/`, from `pnpm db:seed`)
  photographed by a simulated phone. Each one is seen at an angle by a pinhole camera, on a
  wall or table, with uneven light, a colour cast (daylight, lamp or shade), noise and blur,
  saved as JPEG; glass gets a glare spot. The truth is exact and the generator is
  deterministic.

  ```bash
  uv run python -m eval.synth                     # 55 works × 2 → 110 samples
  ```

- **synthetic-v2**: the same works, but the photos break the pipeline's assumptions on
  purpose:

  - coloured walls (sage, terracotta, navy, cream);
  - tiled or striped tables;
  - a passepartout;
  - a spotlight;
  - a green fluorescent cast;
  - mixed light, warm on one side and cool on the other.

  A stage tuned on v1 must not do harm here (`uv run python -m eval.synth --variant v2`).

- **real-v1**: real camera photos. Mark the corners with
  `uv run python -m eval.label_tool <photo folder> --source "Pixel 8, window light"`. A
  `sources.json` in the folder gives each photo its own source and licence; the openly
  licensed Wikimedia Commons photos are recorded this way. There is no scanner, so real
  samples have no reference image yet: they measure corners and glare, not colour.

**Splits.** Every sample belongs to half `a` or half `b`, decided by its work, so the two
photos of one work are never split up. Parameters are tuned on `a` only, and reports use
`--split b`, so a number is never measured on the data it was tuned on.

## Reports (`eval/reports/`, in git)

```bash
uv run python -m eval.run --dataset synthetic-v1 \
  --method v0_default --method v0_manual --version v0
uv run python -m eval.run --dataset synthetic-v1 --split b   --method v0_default --method v0_manual --method v1_auto --method v1_auto_margin --method v1_manual   --pair v1_auto:v0_default --pair v1_auto_margin:v0_default --pair v1_manual:v0_manual --version 1.1.0
```

- `--pair new:base` adds a table comparing two methods on the same samples.
- `--compare <report.json>` compares this run against an earlier report.

These metrics are reported:

- Corner error, as a percentage of the photo's diagonal.
- SSIM and LPIPS against the reference.
- CIEDE2000 ΔE, mean and 95th percentile.
- Blown-glare area.
- Time per sample.

Each metric is also broken down by condition. With `--compare`, every number is marked
better or **KÖTÜ** (worse) against the earlier report. A pipeline change is merged only
when it is not worse.

Methods:

- `v0_default`: the app's starting handles, left untouched.
- `v0_manual`: handles on the true corners, perspective correction only. This is today's
  app at its best.
- `v1_auto`: the pipeline finds the corners itself. It is given the size and surface,
  which a person types in the app anyway.
- `v1_auto_margin`: as `v1_auto`, with "Kenar boşluğunu dahil et" on. Where the pipeline cut away
  a blank margin (a sheet, a mat, a plain backdrop), the second run keeps it.
- `v1_manual`: the pipeline with the true corners. It shows what the light, colour and
  detail stages add.
- `external:<folder>`: outputs made elsewhere, as `<sample id>.jpg`. Use it for the phone's
  document scanner.
