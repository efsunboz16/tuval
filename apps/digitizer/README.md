# Digitizer

The Python side of digitization ([docs/DIGITIZATION.md](../../docs/DIGITIZATION.md)). For
now it holds the measurement setup (ROADMAP 9.1). The service (9.2) and the pipeline (9.3)
come next, and every change to them is judged by these reports.

## Setup

Python 3.12 and [uv](https://docs.astral.sh/uv/) (`pip install uv`). Then:

```bash
cd apps/digitizer
uv sync                 # numpy, OpenCV (headless), scikit-image, colour-science, pytest, ruff
uv sync --extra lpips   # optional: LPIPS (PyTorch CPU, ~250 MB, AlexNet weights on first use)
```

`pnpm lint` and `pnpm test` at the repo root also run this package through uv.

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

- **real-v1**: your own photos. Mark the corners with
  `uv run python -m eval.label_tool <photo folder> --source "Pixel 8, window light"`.
  Without a scanner there is no reference image yet, so real samples measure corners and
  glare, not colour.

## Reports (`eval/reports/`, in git)

```bash
uv run python -m eval.run --dataset synthetic-v1 \
  --method v0_default --method v0_manual --version v0
uv run python -m eval.run ... --version 1.0.0 --compare eval/reports/2026-11-23-v0.json
```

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
- `external:<folder>`: outputs made elsewhere, as `<sample id>.jpg`. Use it for the phone's
  document scanner.
