"""S1's learned half (ROADMAP 9.7, docs/DIGITIZATION.md §4 S1 "ML (v3)").

A small segmentation network (LR-ASPP MobileNetV3, trained in train/ on simulated
photos) says which pixels are the work; the largest region is turned into a quad. The
quad is a candidate for the classic detector to weigh, like the camera's suggestion, and
not the answer on its own: the network sees the photo at 512 px, the classic refinement
puts the edges right at full size.

Runs on the CPU with ONNX Runtime. Without the model file (or the runtime) S1 is the
classic one, and the record says why.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any

import cv2
import numpy as np

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
MEAN = np.array([0.485, 0.456, 0.406], np.float32)  # ImageNet, as the backbone learned
STD = np.array([0.229, 0.224, 0.225], np.float32)


@dataclass(frozen=True)
class Segmentation:
    quad: np.ndarray | None  # (4, 2) photo pixels, TL TR BR BL; None: no work found
    confidence: float  # how well the quad matches the mask (IoU), 0..1
    share: float  # the mask's share of the photo
    notes: dict[str, Any]


@cache
def _session(path: str, threads: int) -> Any:
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def model_path(params: dict[str, Any]) -> Path:
    return MODELS_DIR / params["model"]


@cache
def model_digest(path: str) -> str:
    """The model file's sha256 (first 16 hex digits), recorded with every result."""
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()[:16]


def probabilities(photo: np.ndarray, params: dict[str, Any]) -> np.ndarray:
    """The network's per-pixel probability of "work", at its input scale (long edge
    `inputLongEdge`), cropped back to the photo's proportions."""
    h, w = photo.shape[:2]
    scale = params["inputLongEdge"] / max(h, w)
    size = (max(32, round(w * scale)), max(32, round(h * scale)))
    small = cv2.resize(photo, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    pad_h, pad_w = -size[1] % 32, -size[0] % 32
    x = (small - MEAN) / STD
    x = np.pad(x, ((0, pad_h), (0, pad_w), (0, 0)), mode="reflect")
    x = np.ascontiguousarray(x.transpose(2, 0, 1)[None])
    session = _session(str(model_path(params)), params["threads"])
    (logits,) = session.run(None, {session.get_inputs()[0].name: x})
    logits = logits[0, 0, : size[1], : size[0]]
    return 1.0 / (1.0 + np.exp(-logits))


def _order(points: np.ndarray) -> np.ndarray:
    """TL TR BR BL: by angle round the centre, starting top left."""
    centre = points.mean(axis=0)
    angles = np.arctan2(points[:, 1] - centre[1], points[:, 0] - centre[0])
    points = points[np.argsort(angles)]  # from the left, clockwise in image coordinates
    start = int(np.argmin(points.sum(axis=1)))
    return np.roll(points, -start, axis=0)


def _largest_quad(hull: np.ndarray) -> np.ndarray:
    """The four hull points spanning the largest area (a quad fitted to a convex mask)."""
    points = hull.reshape(-1, 2).astype(np.float64)
    if len(points) > 40:  # thin the hull: corners survive, area changes little
        points = cv2.approxPolyDP(points.astype(np.float32), 1.0, True).reshape(-1, 2)
        points = points.astype(np.float64)
    n = len(points)
    best, best_area = points[:4], -1.0
    # Rotating corners would be O(n); n is small after thinning.
    for i in range(n):
        for k in range(i + 2, n):
            # The best j between i and k, and the best l between k and i, independently.
            js = points[i + 1 : k]
            ls = np.concatenate([points[k + 1 :], points[:i]])
            if len(js) == 0 or len(ls) == 0:
                continue
            a, b = points[i], points[k]
            d = b - a
            cross_j = np.abs(d[0] * (js[:, 1] - a[1]) - d[1] * (js[:, 0] - a[0]))
            cross_l = np.abs(d[0] * (ls[:, 1] - a[1]) - d[1] * (ls[:, 0] - a[0]))
            area = (cross_j.max() + cross_l.max()) / 2
            if area > best_area:
                best_area = area
                best = np.array([a, js[int(np.argmax(cross_j))], b, ls[int(np.argmax(cross_l))]])
    return best


def mask_to_quad(prob: np.ndarray, params: dict[str, Any]) -> tuple[np.ndarray | None, float]:
    """The quad of the largest "work" region, in `prob`'s pixels, and its IoU with it."""
    mask = (prob >= params["threshold"]).astype(np.uint8)
    opening = params.get("opening", 0.0)  # share of the short side (1.5.0 on)
    if opening > 0:
        # Thin bands the network half-believes (a frame's edge, a shadow) join the work's
        # region by narrow bridges and pull the hull's corners out: cut them.
        size = max(3, round(opening * min(mask.shape)) | 1)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)
    if count <= 1:
        return None, 0.0
    largest = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    region = (labels == largest).astype(np.uint8)
    if region.sum() < params["minShare"] * region.size:
        return None, 0.0
    contours, _ = cv2.findContours(region, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    hull = cv2.convexHull(max(contours, key=cv2.contourArea))
    quad = _order(_largest_quad(hull))
    drawn = np.zeros_like(region)
    cv2.fillConvexPoly(drawn, np.round(quad).astype(np.int32), 1)
    union = int((drawn | region).sum())
    iou = float((drawn & region).sum()) / union if union else 0.0
    return quad, iou


def segment(photo: np.ndarray, params: dict[str, Any]) -> Segmentation:
    """The work's quad as the network sees it, in photo pixels."""
    if not model_path(params).exists():
        return Segmentation(None, 0.0, 0.0, {"skipped": "model missing"})
    try:
        prob = probabilities(photo, params)
    except ImportError:
        return Segmentation(None, 0.0, 0.0, {"skipped": "onnxruntime missing"})
    quad, iou = mask_to_quad(prob, params)
    share = float((prob >= params["threshold"]).mean())
    notes = {
        "model": params["model"],
        "sha256": model_digest(str(model_path(params))),
        "iou": round(iou, 3),
        "share": round(share, 3),
    }
    if quad is None:
        return Segmentation(None, 0.0, share, notes)
    h, w = photo.shape[:2]
    scale = np.array([w / prob.shape[1], h / prob.shape[0]])
    return Segmentation(quad * scale, round(iou, 3), share, notes)
