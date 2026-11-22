"""Metrics (docs/DIGITIZATION.md §6). Images are RGB uint8 arrays, sRGB encoded."""

from __future__ import annotations

import warnings
from functools import cache
from typing import Any

with warnings.catch_warnings():
    # colour-science warns that matplotlib (plotting only) is missing.
    warnings.simplefilter("ignore")
    import colour
import cv2
import numpy as np
from skimage.metrics import structural_similarity

# Comparisons run at a fixed scale: fair across image sizes, and quick.
SSIM_LONG_EDGE = 1024
DELTA_E_LONG_EDGE = 256
LPIPS_LONG_EDGE = 512
# ΔE is per pixel; a light blur stops a one-pixel misalignment counting as a colour error.
DELTA_E_BLUR_SIGMA = 1.0
# A blown highlight: every channel at the top of the range.
GLARE_LEVEL = 250
# Blobs smaller than this share of the image are texture, not glare.
GLARE_MIN_BLOB = 0.0005


def corner_error_pct(pred: np.ndarray, truth: np.ndarray, width: int, height: int) -> float:
    """Mean distance between matching corners, as a percentage of the photo's diagonal."""
    pred = np.asarray(pred, dtype=np.float64).reshape(4, 2)
    truth = np.asarray(truth, dtype=np.float64).reshape(4, 2)
    diagonal = float(np.hypot(width, height))
    return float(np.linalg.norm(pred - truth, axis=1).mean() / diagonal * 100)


def resize_long_edge(image: np.ndarray, long_edge: int) -> np.ndarray:
    h, w = image.shape[:2]
    scale = long_edge / max(h, w)
    if scale >= 1:
        return image
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    return cv2.resize(image, size, interpolation=cv2.INTER_AREA)


def align_to(output: np.ndarray, reference: np.ndarray) -> np.ndarray:
    """The output stretched to the reference's size. A wrong aspect ratio is part of the error."""
    h, w = reference.shape[:2]
    if output.shape[:2] == (h, w):
        return output
    shrinking = output.shape[0] * output.shape[1] > h * w
    interpolation = cv2.INTER_AREA if shrinking else cv2.INTER_CUBIC
    return cv2.resize(output, (w, h), interpolation=interpolation)


def _pair(output: np.ndarray, reference: np.ndarray, long_edge: int):
    ref = resize_long_edge(reference, long_edge)
    return align_to(output, ref), ref


def ssim(output: np.ndarray, reference: np.ndarray) -> float:
    """Structural similarity of the luminance, 1 = identical."""
    out, ref = _pair(output, reference, SSIM_LONG_EDGE)
    a = cv2.cvtColor(out, cv2.COLOR_RGB2GRAY)
    b = cv2.cvtColor(ref, cv2.COLOR_RGB2GRAY)
    return float(structural_similarity(a, b, data_range=255))


def to_lab(image: np.ndarray) -> np.ndarray:
    rgb = image.astype(np.float64) / 255.0
    return colour.XYZ_to_Lab(colour.sRGB_to_XYZ(rgb))


def delta_e_2000(output: np.ndarray, reference: np.ndarray) -> tuple[float, float]:
    """CIEDE2000 between output and reference: (mean, 95th percentile)."""
    out, ref = _pair(output, reference, DELTA_E_LONG_EDGE)
    out = cv2.GaussianBlur(out, (0, 0), DELTA_E_BLUR_SIGMA)
    ref = cv2.GaussianBlur(ref, (0, 0), DELTA_E_BLUR_SIGMA)
    de = colour.delta_E(to_lab(out), to_lab(ref), method="CIE 2000")
    return float(np.mean(de)), float(np.percentile(de, 95))


def glare_area_pct(image: np.ndarray) -> float:
    """Share of the image that is blown highlight (all channels clipped), in percent."""
    clipped = (image.min(axis=2) >= GLARE_LEVEL).astype(np.uint8)
    if not clipped.any():
        return 0.0
    count, _, stats, _ = cv2.connectedComponentsWithStats(clipped, connectivity=8)
    min_area = GLARE_MIN_BLOB * clipped.size
    areas = stats[1:count, cv2.CC_STAT_AREA]
    return float(areas[areas >= min_area].sum() / clipped.size * 100)


@cache
def _lpips_model() -> Any | None:
    try:
        import lpips  # optional: uv sync --extra lpips
    except ImportError:
        return None
    return lpips.LPIPS(net="alex", verbose=False)


def lpips_available() -> bool:
    return _lpips_model() is not None


def lpips_distance(output: np.ndarray, reference: np.ndarray) -> float | None:
    """Learned perceptual distance (0 = identical), or None when PyTorch is not installed."""
    model = _lpips_model()
    if model is None:
        return None
    import torch

    out, ref = _pair(output, reference, LPIPS_LONG_EDGE)

    def tensor(image: np.ndarray):
        t = torch.from_numpy(image.astype(np.float32) / 127.5 - 1.0)
        return t.permute(2, 0, 1).unsqueeze(0)

    with torch.no_grad():
        return float(model(tensor(out), tensor(ref)).item())
