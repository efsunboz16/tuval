"""S1 corner error on a split: classic, the model alone, and rules for combining them.

    MODEL=work-seg-2.onnx uv run python -m train.tune_s1 a real-v1,phone-v1,synthetic-v1

Tuning tool for ROADMAP 9.7 (split a only; reports are made on b by eval.run).
"""

import os
import sys
import warnings
from pathlib import Path

import cv2
import numpy as np

from eval.dataset import load_dataset
from eval.metrics import corner_error_pct
from pipeline.card import find_card
from pipeline.detect import _fit_quad, detect, edge_map
from pipeline.params import load_params
from pipeline.segment import segment

warnings.filterwarnings("ignore")
P = load_params("1.5.0")
P["S1ml"]["model"] = os.environ.get("MODEL", P["S1ml"]["model"])
split = sys.argv[1]
sets = sys.argv[2].split(",")
variants = {
    "classic": None,
    "chosen": {},  # params/1.5.0.json as it stands
}
out = {}
for name in sets:
    errs = {k: [] for k in [*variants, "model"]}
    for s in load_dataset(Path("eval/data") / name, split=split):
        photo = s.photo()
        h, w = photo.shape[:2]
        truth = s.label.corners
        card = find_card(photo, P["card"])
        avoid = None if card is None else card.quad
        seg = segment(photo, P["S1ml"])
        for k, over in variants.items():
            if over is None:
                found = detect(photo, P["S1"], s.label.surface, None, avoid)
            else:
                found = detect(
                    photo,
                    {**P["S1"], **over},
                    s.label.surface,
                    None,
                    avoid,
                    seg.quad,
                    seg.confidence,
                )
            errs[k].append(corner_error_pct(found.corners, truth, w, h))
        if seg.quad is not None:
            s1 = P["S1"]
            scale = min(1.0, s1["workLongEdge"] / max(h, w))
            small = cv2.resize(
                photo, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA
            )
            support = cv2.dilate(edge_map(small, s1), np.ones((3, 3), np.uint8))
            q = _fit_quad(photo, seg.quad, support, scale, s1, "learnedReach", "learned").corners
            errs["model"].append(corner_error_pct(q, truth, w, h))
        else:
            errs["model"].append(errs["classic"][-1])
        print(
            name,
            s.label.id,
            f"conf {seg.confidence:.3f}",
            " ".join(f"{k}={v[-1]:.2f}" for k, v in errs.items()),
            flush=True,
        )
    out[name] = {k: (float(np.mean(v)), float(np.median(v)), len(v)) for k, v in errs.items()}
print("\nSUMMARY (mean / median %)")
for name, r in out.items():
    print(name, "n=", r["classic"][2])
    for k, (m, med, _n) in r.items():
        print(f"   {k:20s} {m:6.2f} {med:6.2f}")
