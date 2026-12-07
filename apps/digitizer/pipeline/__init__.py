"""The digitization pipeline (docs/DIGITIZATION.md §4), classic v1.

    S0 decode → S1 edge → S2 perspective → S5 glare → S3 light → S4 colour → S6 detail
    → S7 JPEG → S8 score

S1 also asks a segmentation model (1.5.0, ROADMAP 9.7, pipeline/segment.py) where the
work is; its quad is a candidate the classic detector weighs, and without the model file
S1 is the classic one. A result far from the camera's suggestion is marked uncertain
(1.6.0, ROADMAP 12.3a).
A calibration card beside the work (1.4.0, ROADMAP 9.6c) is looked for first: S1 does not
take it for the work, S3 and S4 leave it out of the surround, and S4 corrects the colour
by it. Without a card everything runs as in 1.3.0.
S5 (1.3.0, ROADMAP 9.6b) runs only for a burst: the other frames fill the first one's
glare, before the light and colour stages measure anything. A single photo goes through
as before; its glare is reported by S8.
Each stage reads its parameters from params/<version>.json and writes what it did into
`params` of the result. Colour stages run in linear light on the rectified work, which is
far smaller than the photo.
"""

from __future__ import annotations

import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from pipeline.card import Card, find_card, grown, share_inside
from pipeline.colour import balance
from pipeline.detail import enhance_detail
from pipeline.detect import detect
from pipeline.geometry import (
    AspectSource,
    QuadInvalidError,
    check_quad,
    sized_output,
    warp_quad,
)
from pipeline.glare import remove_glare
from pipeline.ingest import FrameInvalidError, decode
from pipeline.light import flatten_light, sample_surround
from pipeline.output import encode_jpeg
from pipeline.params import Params, load_params
from pipeline.quality import assess
from pipeline.segment import segment
from pipeline.srgb import to_linear, to_srgb

PIPELINE_VERSION = "1.6.0"


@dataclass(frozen=True)
class Hints:
    """What the phone and the person tell the pipeline."""

    corners: np.ndarray | None = None  # (4, 2) TL TR BR BL, upright photo pixels
    # The phone's live detection (ROADMAP 9.6a): a candidate, not an order like `corners`.
    suggested_corners: np.ndarray | None = None
    physical_size: tuple[float, float] | None = None  # height, width in cm
    surface: str = "paper"
    calibration_card: bool = False
    # Off: geometry only (S1, S2), as the person's "automatic enhancement" switch.
    enhance: bool = True


@dataclass
class Result:
    image: np.ndarray  # the final work, sRGB uint8
    corners: np.ndarray
    corner_confidence: float
    # Detected corners with the plain margin round the work included, when there is one.
    alternate_corners: np.ndarray | None
    aspect_source: AspectSource
    quality: dict[str, Any]
    params: dict[str, Any]
    timings_ms: dict[str, float] = field(default_factory=dict)
    jpeg: bytes = b""

    @property
    def calibration_card(self) -> str | None:
        """ "used": S4 corrected the colour by a card; "unusable": a card was beside the work
        but could not be trusted (too few patches, greys that disagree); None: no card, a
        card on the work, or no colour stage (enhancement off)."""
        card, colour = self.params.get("card"), self.params.get("S4")
        if card is None or "ignored" in card or colour is None:
            return None
        return "used" if colour.get("method") == "card" else "unusable"

    @property
    def width(self) -> int:
        return int(self.image.shape[1])

    @property
    def height(self) -> int:
        return int(self.image.shape[0])


def process(
    photo: np.ndarray,
    hints: Hints,
    max_long_edge: int,
    params: Params | None = None,
    others: list[np.ndarray] | None = None,
) -> Result:
    """Run S1 to S6 and S8 over an upright RGB uint8 photo (no encoding); `others` are a
    burst's other frames, for S5."""
    p = params or load_params(PIPELINE_VERSION)
    timings: dict[str, float] = {}
    record: dict[str, Any] = {"version": PIPELINE_VERSION}

    @contextmanager
    def stage(name: str) -> Iterator[None]:
        started = time.perf_counter()
        yield
        timings[name] = round((time.perf_counter() - started) * 1000, 1)

    h, w = photo.shape[:2]
    record["input"] = {"width": w, "height": h}

    with stage("S1"):
        # The card is found with the work, and timed with it.
        card: Card | None = find_card(photo, p["card"]) if "card" in p else None
        if hints.corners is not None:
            check_quad(hints.corners, w, h)
            corners = np.asarray(hints.corners, dtype=np.float64)
            confidence = 1.0
            alternate = None
            record["S1"] = {"source": "hint"}
        else:
            suggestion = hints.suggested_corners
            if suggestion is not None:
                try:
                    check_quad(suggestion, w, h)
                except QuadInvalidError:
                    suggestion = None  # a stale or broken suggestion is ignored, not an error
            avoid = None if card is None else card.quad
            # The segmentation model's quad (1.5.0, ROADMAP 9.7): a candidate S1 weighs.
            learned = segment(photo, p["S1ml"]) if "S1ml" in p else None
            found = detect(
                photo,
                p["S1"],
                hints.surface,
                suggestion,
                avoid,
                None if learned is None else learned.quad,
                0.0 if learned is None else learned.confidence,
            )
            corners, confidence, alternate = found.corners, found.confidence, found.outer
            record["S1"] = {
                "source": "detected",
                "method": found.method,
                "confidence": confidence,
                "suggested": suggestion is not None,
            }
            if found.suggestion_overlap is not None:
                record["S1"]["suggestionOverlap"] = found.suggestion_overlap
            if learned is not None:
                record["S1"]["learned"] = learned.notes

    if card is not None:
        inside = share_inside(card.quad, corners)
        record["card"] = {"kind": card.kind, "insideWork": round(inside, 3)}
        # Without a work found the corners are the whole frame: the card is still beside it.
        found_work = record["S1"].get("method") != "none"
        if found_work and inside > p["card"]["maxInsideWork"]:
            card = None  # on the work, or the work's own pattern: not a card beside it
            record["card"]["ignored"] = "inside the work"

    with stage("S2"):
        size, aspect_source, notes = sized_output(
            corners, max_long_edge, hints.physical_size, (w, h), p["S2"]
        )
        work = warp_quad(photo, corners, size)
        record["S2"] = {"aspectSource": aspect_source, "width": size[0], "height": size[1], **notes}

    result = work
    if hints.enhance:
        if others and "S5" in p:
            with stage("S5"):
                work, record["S5"] = remove_glare(work, others, p["S5"])
        linear = to_linear(work)
        with stage("S3"):
            exclude = None if card is None else grown(card.quad, p["card"]["surroundGrow"])
            surround = sample_surround(photo, corners, size, p["surround"], exclude)
            linear, record["S3"] = flatten_light(linear, surround, p["S3"])
        with stage("S4"):
            linear, record["S4"] = balance(linear, p["S4"], hints.calibration_card, surround, card)
        with stage("S6"):
            result, record["S6"] = enhance_detail(to_srgb(linear), p["S6"])
    else:
        record["enhance"] = False

    with stage("S8"):
        quality = assess(work, result, confidence, p["S8"])

    record["S7"] = {"format": "jpeg", "quality": p["S7"]["jpegQuality"], "icc": "sRGB"}
    return Result(result, corners, confidence, alternate, aspect_source, quality, record, timings)


def digitize(
    frames: list[bytes], hints: Hints, max_long_edge: int, params: Params | None = None
) -> Result:
    """Decode, process and encode. The first frame is the photo; the others (a burst) only
    lend S5 what the first one's glare hides."""
    p = params or load_params(PIPELINE_VERSION)
    started = time.perf_counter()
    photo = decode(frames[0])
    others = [decode(frame) for frame in frames[1:]]
    decode_ms = round((time.perf_counter() - started) * 1000, 1)

    result = process(photo, hints, max_long_edge, p, others)
    started = time.perf_counter()
    result.jpeg = encode_jpeg(result.image, p["S7"]["jpegQuality"])
    result.timings_ms = {"S0": decode_ms, **result.timings_ms}
    result.timings_ms["S7"] = round((time.perf_counter() - started) * 1000, 1)
    result.params["framesUsed"] = result.params.get("S5", {}).get("used", 1)
    return result


__all__ = [
    "PIPELINE_VERSION",
    "FrameInvalidError",
    "Hints",
    "QuadInvalidError",
    "Result",
    "digitize",
    "process",
]
