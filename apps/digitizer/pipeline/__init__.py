"""The digitization pipeline (docs/DIGITIZATION.md §4).

0.2.x is v0 on the server: the person's corners (or the whole frame) and perspective
correction, nothing else. ROADMAP 9.3 brings S1 detection, light, colour and the score.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from pipeline.geometry import (
    AspectSource,
    QuadInvalidError,
    check_quad,
    frame_quad,
    sized_output,
    warp_quad,
)
from pipeline.ingest import FrameInvalidError, decode
from pipeline.output import JPEG_QUALITY, encode_jpeg

PIPELINE_VERSION = "0.2.0"


@dataclass(frozen=True)
class Hints:
    """What the phone and the person tell the pipeline."""

    corners: np.ndarray | None = None  # (4, 2) TL TR BR BL, upright photo pixels
    physical_size: tuple[float, float] | None = None  # height, width in cm
    surface: str = "paper"
    calibration_card: bool = False


@dataclass
class Result:
    jpeg: bytes
    width: int
    height: int
    corners: np.ndarray
    aspect_source: AspectSource
    params: dict[str, Any]
    timings_ms: dict[str, float] = field(default_factory=dict)


def digitize(frames: list[bytes], hints: Hints, max_long_edge: int) -> Result:
    """Run the pipeline over the frames. v0 uses the first frame only (S5 is ROADMAP 9.6)."""
    timings: dict[str, float] = {}

    def timed(stage: str, started: float) -> None:
        timings[stage] = round((time.perf_counter() - started) * 1000, 1)

    started = time.perf_counter()
    photo = decode(frames[0])
    timed("S0", started)
    h, w = photo.shape[:2]

    started = time.perf_counter()
    if hints.corners is not None:
        check_quad(hints.corners, w, h)
        corners = np.asarray(hints.corners, dtype=np.float64)
    else:
        corners = frame_quad(w, h)
    timed("S1", started)

    started = time.perf_counter()
    size, aspect_source = sized_output(corners, max_long_edge, hints.physical_size)
    image = warp_quad(photo, corners, size)
    timed("S2", started)

    started = time.perf_counter()
    jpeg = encode_jpeg(image)
    timed("S7", started)

    params = {
        "framesUsed": 1,
        "input": {"width": w, "height": h},
        "S1": {"source": "hint" if hints.corners is not None else "frame"},
        "S2": {"aspectSource": aspect_source, "interpolation": "lanczos4"},
        "S7": {"format": "jpeg", "quality": JPEG_QUALITY, "width": size[0], "height": size[1]},
    }
    return Result(jpeg, size[0], size[1], corners, aspect_source, params, timings)


__all__ = [
    "PIPELINE_VERSION",
    "FrameInvalidError",
    "Hints",
    "QuadInvalidError",
    "Result",
    "digitize",
]
