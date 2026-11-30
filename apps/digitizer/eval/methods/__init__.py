"""Methods under evaluation. Each turns a photo into the digitized work.

A method gets the photo and the sample's label, and returns its corners (if it finds
any) and the output image. It may read the label only for what a person would give the
app (the physical size, the surface); never the true corners, except `v0_manual`, which
stands for a person placing the handles perfectly.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import cv2
import numpy as np

from eval.dataset import Sample, read_rgb
from pipeline import PIPELINE_VERSION, Hints, process
from pipeline.geometry import output_size, warp_quad
from pipeline.params import Params, load_params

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


def v0_default(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v0 when the person leaves the handles where they start."""
    h, w = photo.shape[:2]
    quad = default_quad(w, h, APP_START_INSET)
    return MethodResult(quad, warp_quad(photo, quad, output_size(quad, OUTPUT_MAX_EDGE)))


def v0_manual(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v0 at its best: handles on the true corners, perspective only, no colour or light."""
    quad = sample.label.corners
    return MethodResult(quad, warp_quad(photo, quad, output_size(quad, OUTPUT_MAX_EDGE)))


def _hints(sample: Sample, corners: np.ndarray | None) -> Hints:
    size = sample.label.physical_size
    return Hints(corners=corners, physical_size=size, surface=sample.label.surface)


def v1_auto(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v1: corners found by the pipeline, with the size and surface a person would type."""
    result = process(photo, _hints(sample, None), OUTPUT_MAX_EDGE)
    return MethodResult(result.corners, result.image)


def v1_auto_margin(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v1 with "Kenar boşluğunu dahil et" on: where the pipeline cut a blank margin away
    (paper, mat, backdrop), the person keeps it, as the app's second run does."""
    result = process(photo, _hints(sample, None), OUTPUT_MAX_EDGE)
    if result.alternate_corners is not None:
        result = process(photo, _hints(sample, result.alternate_corners), OUTPUT_MAX_EDGE)
    return MethodResult(result.corners, result.image)


@cache
def _device_quads(dataset: Path) -> dict[str, list[list[float]] | None]:
    """The camera's live detections for a set, written by
    apps/mobile/scripts/eval-quad-detect.ts (preview-sized frames, photo pixels)."""
    path = dataset / "device-quads.json"
    if not path.exists():
        raise FileNotFoundError(
            f"{path} missing: run `node apps/mobile/scripts/eval-quad-detect.ts {dataset.name}`"
        )
    return json.loads(path.read_text(encoding="utf-8"))


def v1_suggested(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v1 with the camera's live corners as a suggestion (ROADMAP 9.6a), as the app sends
    them; without a detection it is `v1_auto`."""
    quad = _device_quads(sample.folder.parent).get(sample.label.id)
    hints = Hints(
        suggested_corners=None if quad is None else np.asarray(quad, dtype=np.float64),
        physical_size=sample.label.physical_size,
        surface=sample.label.surface,
    )
    result = process(photo, hints, OUTPUT_MAX_EDGE)
    return MethodResult(result.corners, result.image)


def _others(sample: Sample) -> list[np.ndarray]:
    return [read_rgb(sample.folder / frame) for frame in sample.label.frames]


def v2_burst(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v1_auto with the burst's other frames (S5, ROADMAP 9.6b); for a single photo it is
    `v1_auto`."""
    result = process(photo, _hints(sample, None), OUTPUT_MAX_EDGE, others=_others(sample))
    return MethodResult(result.corners, result.image)


def v2_burst_manual(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v2_burst with the handles on the true corners: what S5 itself adds."""
    hints = _hints(sample, sample.label.corners)
    result = process(photo, hints, OUTPUT_MAX_EDGE, others=_others(sample))
    return MethodResult(result.corners, result.image)


def v1_manual(sample: Sample, photo: np.ndarray) -> MethodResult:
    """v1 with the handles on the true corners: what light, colour and detail add."""
    result = process(photo, _hints(sample, sample.label.corners), OUTPUT_MAX_EDGE)
    return MethodResult(result.corners, result.image)


def _without_card() -> Params:
    """The current parameters with the card search off: the photo as 1.3.0 read it, card
    and all (ROADMAP 9.6c's "before")."""
    params = load_params(PIPELINE_VERSION)
    params["card"]["enabled"] = False
    return params


def v1_no_card(sample: Sample, photo: np.ndarray) -> MethodResult:
    """`v1_auto` blind to a calibration card beside the work."""
    result = process(photo, _hints(sample, None), OUTPUT_MAX_EDGE, _without_card())
    return MethodResult(result.corners, result.image)


def v1_manual_no_card(sample: Sample, photo: np.ndarray) -> MethodResult:
    """`v1_manual` blind to the card: what the card adds to colour alone."""
    hints = _hints(sample, sample.label.corners)
    result = process(photo, hints, OUTPUT_MAX_EDGE, _without_card())
    return MethodResult(result.corners, result.image)


def _classic() -> Params:
    """The current parameters without the segmentation model: S1 as 1.4.0 ran it."""
    params = load_params(PIPELINE_VERSION)
    params.pop("S1ml", None)
    return params


def v1_classic(sample: Sample, photo: np.ndarray) -> MethodResult:
    """`v1_auto` with the classic S1 only (ROADMAP 9.7's "before")."""
    result = process(photo, _hints(sample, None), OUTPUT_MAX_EDGE, _classic())
    return MethodResult(result.corners, result.image)


def v3_model(sample: Sample, photo: np.ndarray) -> MethodResult:
    """The segmentation model's quad alone, fitted to the edges, no classic candidates:
    what the model knows by itself."""
    from pipeline.detect import _fit_quad, edge_map
    from pipeline.segment import segment

    params = load_params(PIPELINE_VERSION)
    found = segment(photo, params["S1ml"])
    if found.quad is None:
        return v1_classic(sample, photo)
    s1 = params["S1"]
    h, w = photo.shape[:2]
    scale = min(1.0, s1["workLongEdge"] / max(h, w))
    small = cv2.resize(photo, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    support = cv2.dilate(edge_map(small, s1), np.ones((3, 3), np.uint8))
    detection = _fit_quad(photo, found.quad, support, scale, s1, "learnedReach", "learned")
    hints = _hints(sample, detection.corners)
    result = process(photo, hints, OUTPUT_MAX_EDGE, params)
    return MethodResult(result.corners, result.image)


def external(results_dir: Path) -> Method:
    """Outputs made elsewhere, such as the phone's document scanner: `<id>.jpg` per sample."""

    def method(sample: Sample, photo: np.ndarray) -> MethodResult:
        """Outputs made outside this code (e.g. the phone's document scanner)."""
        path = results_dir / f"{sample.label.id}.jpg"
        if not path.exists():
            raise FileNotFoundError(f"no external result for {sample.label.id}: {path}")
        return MethodResult(None, read_rgb(path))

    return method


METHODS: dict[str, Method] = {
    "v0_default": v0_default,
    "v0_manual": v0_manual,
    "v1_auto": v1_auto,
    "v1_auto_margin": v1_auto_margin,
    "v1_suggested": v1_suggested,
    "v1_manual": v1_manual,
    "v2_burst": v2_burst,
    "v2_burst_manual": v2_burst_manual,
    "v1_no_card": v1_no_card,
    "v1_manual_no_card": v1_manual_no_card,
    "v1_classic": v1_classic,
    "v3_model": v3_model,
}


def resolve(name: str) -> Method:
    """A registered method, or `external:<folder>` for outputs made outside this code."""
    if name.startswith("external:"):
        return external(Path(name.removeprefix("external:")))
    if name not in METHODS:
        raise KeyError(f"unknown method {name!r}; known: {', '.join(METHODS)}")
    return METHODS[name]


__all__ = ["METHODS", "Method", "MethodResult", "output_size", "resolve", "warp_quad"]
