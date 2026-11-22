"""Methods under evaluation. Each turns a photo into the digitized work.

A method gets the photo and the sample's label, and returns its corners (if it finds
any) and the output image. It may read the label only for what a person would give the
app (the physical size, the surface); never the true corners, except `v0_manual`, which
stands for a person placing the handles perfectly.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from eval.dataset import Sample, read_rgb

# Same as the app (apps/mobile/src/features/upload/render.ts, duzenle.tsx).
OUTPUT_MAX_EDGE = 4096
APP_START_INSET = 0.04


@dataclass(frozen=True)
class MethodResult:
    corners: np.ndarray | None  # (4, 2) TL TR BR BL in photo pixels
    image: np.ndarray  # RGB uint8


Method = Callable[[Sample, np.ndarray], MethodResult]


def default_quad(width: int, height: int, inset: float) -> np.ndarray:
    """The app's starting handles: the photo's corners moved in by `inset` of each side."""
    dx, dy = width * inset, height * inset
    return np.array(
        [[dx, dy], [width - dx, dy], [width - dx, height - dy], [dx, height - dy]],
        dtype=np.float64,
    )


def output_size(quad: np.ndarray, max_edge: int) -> tuple[int, int]:
    """(width, height) as the app computes it: the longer of each pair of opposite sides."""
    tl, tr, br, bl = quad
    width = max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl))
    height = max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr))
    scale = min(1.0, max_edge / max(width, height))
    return max(1, round(width * scale)), max(1, round(height * scale))


def warp_quad(photo: np.ndarray, quad: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    width, height = size
    target = np.array([[0, 0], [width, 0], [width, height], [0, height]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(quad.astype(np.float32), target)
    return cv2.warpPerspective(photo, matrix, (width, height), flags=cv2.INTER_LANCZOS4)


def v0_default(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v0 when the person leaves the handles where they start."""
    h, w = photo.shape[:2]
    quad = default_quad(w, h, APP_START_INSET)
    return MethodResult(quad, warp_quad(photo, quad, output_size(quad, OUTPUT_MAX_EDGE)))


def v0_manual(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v0 at its best: handles on the true corners, perspective only, no colour or light."""
    quad = sample.label.corners
    return MethodResult(quad, warp_quad(photo, quad, output_size(quad, OUTPUT_MAX_EDGE)))


def external(results_dir: Path) -> Method:
    """Outputs made elsewhere, such as the phone's document scanner: `<id>.jpg` per sample."""

    def method(sample: Sample, photo: np.ndarray) -> MethodResult:
        """Outputs made outside this code (e.g. the phone's document scanner)."""
        path = results_dir / f"{sample.label.id}.jpg"
        if not path.exists():
            raise FileNotFoundError(f"no external result for {sample.label.id}: {path}")
        return MethodResult(None, read_rgb(path))

    return method


METHODS: dict[str, Method] = {"v0_default": v0_default, "v0_manual": v0_manual}


def resolve(name: str) -> Method:
    """A registered method, or `external:<folder>` for outputs made outside this code."""
    if name.startswith("external:"):
        return external(Path(name.removeprefix("external:")))
    if name not in METHODS:
        raise KeyError(f"unknown method {name!r}; known: {', '.join(METHODS)}")
    return METHODS[name]


__all__ = ["METHODS", "Method", "MethodResult", "resolve"]
