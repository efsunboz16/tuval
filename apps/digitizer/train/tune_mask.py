"""Model-only corner error for mask post-processing options (threshold, opening), split a."""

import sys
import warnings
from pathlib import Path

import numpy as np

from eval.dataset import load_dataset
from eval.metrics import corner_error_pct
from pipeline.params import load_params
from pipeline.segment import mask_to_quad, probabilities

warnings.filterwarnings("ignore")
P = load_params("1.5.0")
ML = {**P["S1ml"], "model": "work-seg-2.onnx"}
opts = [(t, o) for t in (0.5, 0.7, 0.85) for o in (0.0, 0.02, 0.05, 0.08)]
for name in sys.argv[2].split(","):
    errs = {o: [] for o in opts}
    for s in load_dataset(Path("eval/data") / name, split=sys.argv[1]):
        photo = s.photo()
        h, w = photo.shape[:2]
        prob = probabilities(photo, ML)
        for t, o in opts:
            q, _ = mask_to_quad(prob, {**ML, "threshold": t, "opening": o})
            q = None if q is None else q * np.array([w / prob.shape[1], h / prob.shape[0]])
            errs[(t, o)].append(
                10.0 if q is None else min(10.0, corner_error_pct(q, s.label.corners, w, h))
            )
    print(name, len(errs[opts[0]]))
    for k, v in errs.items():
        print(
            f"  thr {k[0]:.2f} open {k[1]:.2f}  mean {np.mean(v):5.2f}  median {np.median(v):5.2f}"
        )
