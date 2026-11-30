"""Training scenes for the segmentation model: works photographed by the simulated phone.

    uv run python -m train.make_data --count 12000

Each scene is drawn by the evaluation's own simulator (eval/synth.py) at full size, then
shrunk to TRAIN_LONG_EDGE with its mask (255 = the work). Conditions mix v1, v2 (coloured
walls, tiles and cloth, a passepartout, spotlights, odd light) and calibration cards, so
the model meets every trap the classic detector falls into. The mask is the work itself,
as the evaluation labels it: a passepartout or a paper margin round it is not the work.

`--frames` gives that share of the scenes a picture frame (gilt, ornate, wood, black...)
round the work, sometimes with a liner: the frame is not the work either.

Works: the 500 downloaded ones (train/fetch_works.py) and the seed works of split `a`
only. Split `b` works are never seen: the reports are measured on them.
"""

from __future__ import annotations

import argparse
import json
from dataclasses import replace
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np

from eval.dataset import read_rgb, split_of, write_rgb
from eval.metrics import resize_long_edge
from eval.synth import (
    REFERENCE_LONG_EDGE,
    SEED_ASSETS,
    draw_card,
    draw_conditions,
    draw_frame_conditions,
    draw_v2,
    render,
)

TRAIN_LONG_EDGE = 640
DATA = Path(__file__).parent / "data"
WORKS = DATA / "works"
OUT = DATA / "scenes"


def work_files() -> list[Path]:
    """Downloaded works and the seed works of split `a`."""
    files = sorted(WORKS.glob("*.jpg"))
    manifest = json.loads((SEED_ASSETS / "manifest.json").read_text(encoding="utf-8"))
    for entry in sorted(manifest["artworks"].values(), key=lambda e: e["key"]):
        if split_of(entry["key"]) == "a":
            files.append(SEED_ASSETS / entry["file"])
    return files


def make_one(job: tuple[int, str, int, float]) -> str | None:
    index, path, seed, frames = job
    rng = np.random.default_rng(seed)
    reference = resize_long_edge(read_rgb(Path(path)), REFERENCE_LONG_EDGE)
    ref_h, ref_w = reference.shape[:2]
    if min(ref_h, ref_w) < 64:
        return None
    width_cm = float(np.round(rng.uniform(15, 80), 1))
    physical = (float(np.round(width_cm * ref_h / ref_w, 1)), width_cm)
    surface = str(rng.choice(["paper", "canvas", "glass"], p=[0.55, 0.25, 0.2]))
    cond = draw_conditions(rng, surface)
    roll = rng.random()
    if roll < 0.5:
        cond = draw_v2(rng, cond)
    # Smaller works in the frame too: the classic detector loses them on busy ground.
    cond = replace(cond, coverage=float(rng.uniform(0.3, 0.9)))
    if rng.random() < frames:
        # A framed painting: museum photos (real-v1) are mostly these, and the frame is
        # not the work. Often a liner or mat inside it.
        cond = replace(cond, frame=draw_frame_conditions(rng), background="wall", pattern=None)
        if rng.random() < 0.3:
            liner = (int(rng.integers(200, 240)), int(rng.integers(190, 230)), 180)
            cond = replace(cond, mat=(float(rng.uniform(0.015, 0.06)), liner))
    card = draw_card(rng, (ref_w, ref_h), physical) if rng.random() < 0.15 else None
    if card is not None:
        cond = replace(cond, coverage=float(rng.uniform(0.35, 0.62)))
    try:
        photo, quad, _ = render(reference, physical, cond, rng, card)
    except RuntimeError:
        return None  # could not frame it (a card that does not fit): skip
    h, w = photo.shape[:2]
    mask = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(mask, np.round(quad * 16).astype(np.int32), 255, cv2.LINE_AA, shift=4)
    scale = TRAIN_LONG_EDGE / max(h, w)
    size = (round(w * scale), round(h * scale))
    photo = cv2.resize(photo, size, interpolation=cv2.INTER_AREA)
    mask = cv2.resize(mask, size, interpolation=cv2.INTER_AREA)
    name = f"{index:05d}"
    write_rgb(OUT / f"{name}.jpg", photo, jpeg_quality=int(rng.integers(80, 96)))
    cv2.imwrite(str(OUT / f"{name}.png"), mask)
    return name


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--count", type=int, default=12000)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--start", type=int, default=0, help="first scene index")
    parser.add_argument("--frames", type=float, default=0.0, help="share with a picture frame")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    files = work_files()
    jobs = [
        (i, str(files[i % len(files)]), args.seed * 1_000_003 + i, args.frames)
        for i in range(args.start, args.start + args.count)
        if not (OUT / f"{i:05d}.png").exists()
    ]
    print(f"{len(files)} works, {len(jobs)} scenes to make")
    made = 0
    with Pool(args.workers) as pool:
        for name in pool.imap_unordered(make_one, jobs, chunksize=8):
            made += name is not None
            if made and made % 500 == 0:
                print(f"{made} made", flush=True)
    print(f"{made} scenes -> {OUT}")


if __name__ == "__main__":
    main()
