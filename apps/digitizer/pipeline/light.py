"""S3 — flattening the light (docs/DIGITIZATION.md §4).

The light is read from the wall or table just around the work, never from the work
itself: a dark passage in a painting is not a shadow. The surround is brought into the
work's own (rectified) coordinates, a low-order polynomial is fitted to its log luminance,
and the work is divided by that surface, at limited strength. A busy surround (a
patterned table, clutter) gives no trustworthy surface, and the stage is skipped.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np

from pipeline.srgb import luminance, to_linear


def rectified_with_margin(
    photo: np.ndarray,
    quad: np.ndarray,
    size: tuple[int, int],
    margin: float,
    exclude: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """The photo warped so the work fills [0, 1]², with `margin` of surround on each side.

    Returns the warped sRGB image, a mask of pixels that came from inside the photo (and
    outside the `exclude` quad, a calibration card), and the u, v coordinates (work = 0..1)
    of every pixel.
    """
    w, h = size
    mx, my = margin * w, margin * h
    canvas = (round(w + 2 * mx), round(h + 2 * my))
    target = np.array([[mx, my], [mx + w, my], [mx + w, my + h], [mx, my + h]], dtype=np.float32)
    # Shrink first (area averaging), then warp: warping alone would pick single noisy pixels.
    quad = np.asarray(quad, dtype=np.float64)
    shrink = min(1.0, 2 * max(canvas) / max(photo.shape[:2]))
    if shrink < 1:
        small = (round(photo.shape[1] * shrink), round(photo.shape[0] * shrink))
        photo = cv2.resize(photo, small, interpolation=cv2.INTER_AREA)
        quad = quad * shrink
        exclude = None if exclude is None else np.asarray(exclude, dtype=np.float64) * shrink
    matrix = cv2.getPerspectiveTransform(quad.astype(np.float32), target)
    warped = cv2.warpPerspective(photo, matrix, canvas, flags=cv2.INTER_LINEAR)
    ones = np.full(photo.shape[:2], 255, np.uint8)
    if exclude is not None:
        cv2.fillConvexPoly(ones, np.round(exclude).astype(np.int32), 0)
    valid = cv2.warpPerspective(ones, matrix, canvas, flags=cv2.INTER_NEAREST) == 255
    ys, xs = np.mgrid[0 : canvas[1], 0 : canvas[0]].astype(np.float32)
    return warped, valid, (xs + 0.5 - mx) / w, (ys + 0.5 - my) / h


def design(u: np.ndarray, v: np.ndarray, degree: int) -> np.ndarray:
    """Polynomial terms u^i v^j with i + j <= degree, centred on the work."""
    u, v = u - 0.5, v - 0.5
    return np.stack([u**i * v**j for i in range(degree + 1) for j in range(degree + 1 - i)], -1)


def robust_fit(x: np.ndarray, y: np.ndarray, rounds: int = 4) -> tuple[np.ndarray, float]:
    """Least squares that drops outliers (2.5 robust sigmas) and refits. (coef, sigma)."""
    keep = np.ones(len(y), bool)
    coef = np.zeros(x.shape[1])
    sigma = 0.0
    for _ in range(rounds):
        coef, *_ = np.linalg.lstsq(x[keep], y[keep], rcond=None)
        residual = y - x @ coef
        sigma = 1.4826 * float(np.median(np.abs(residual[keep])))
        new_keep = np.abs(residual) <= max(2.5 * sigma, 1e-4)
        if (new_keep == keep).all():
            break
        keep = new_keep
    return coef, sigma


@dataclass(frozen=True)
class Surround:
    """The wall or table around the work, in the work's coordinates, at low resolution."""

    u: np.ndarray  # coordinates of usable pixels (work = 0..1)
    v: np.ndarray
    rgb: np.ndarray  # (n, 3) linear RGB of usable pixels
    sides: int  # sides with enough usable surround
    size: tuple[int, int]  # low-resolution work size the field is evaluated at

    @property
    def log_luminance(self) -> np.ndarray:
        return np.log(np.maximum(luminance(self.rgb), 1e-4))


def sample_surround(
    photo: np.ndarray,
    quad: np.ndarray,
    work_size: tuple[int, int],
    params: dict[str, Any],
    exclude: np.ndarray | None = None,
) -> Surround:
    """The surround of the work; `exclude` (a calibration card, grown a little) is left
    out: its black and white patches are not the wall."""
    out_w, out_h = work_size
    scale = params["fieldLongEdge"] / max(out_w, out_h)
    size = (max(8, round(out_w * scale)), max(8, round(out_h * scale)))
    warped, valid, u, v = rectified_with_margin(photo, quad, size, params["marginShare"], exclude)
    gap = params["gapShare"]
    outside = (u < -gap) | (u > 1 + gap) | (v < -gap) | (v > 1 + gap)
    # Pixels clipped to white or black say nothing about the light.
    usable = valid & outside & (warped.max(axis=2) < 250) & (warped.min(axis=2) > 5)
    side_masks = (
        (v < -gap) & (u > 0) & (u < 1),
        (v > 1 + gap) & (u > 0) & (u < 1),
        (u < -gap) & (v > 0) & (v < 1),
        (u > 1 + gap) & (v > 0) & (v < 1),
    )
    sides = sum(
        (usable & mask).sum() >= params["minSideCoverage"] * max(1, mask.sum())
        for mask in side_masks
    )
    return Surround(u[usable], v[usable], to_linear(warped[usable]), int(sides), size)


def flatten_light(
    work: np.ndarray, surround: Surround, params: dict[str, Any]
) -> tuple[np.ndarray, dict[str, Any]]:
    """`work`: the rectified work in linear RGB. Returns it flattened, with notes."""
    if not params["enabled"]:
        return work, {"applied": False, "reason": "off"}
    out_h, out_w = work.shape[:2]
    notes: dict[str, Any] = {"sides": surround.sides}
    if surround.sides < 2:
        return work, {**notes, "applied": False, "reason": "no surround"}
    # With the surround on two or three sides only, a plane is all that extrapolates safely.
    degree = params["degree"] if surround.sides >= params["minSidesForFullDegree"] else 1

    coef, sigma = robust_fit(design(surround.u, surround.v, degree), surround.log_luminance)
    notes.update(degree=degree, residual=round(sigma, 4))
    if sigma > params["maxResidual"]:
        return work, {**notes, "applied": False, "reason": "busy surround"}

    size = surround.size
    gu, gv = np.meshgrid(
        np.linspace(0, 1, size[0], dtype=np.float32), np.linspace(0, 1, size[1], dtype=np.float32)
    )
    field = design(gu, gv, degree) @ coef
    field -= field.mean()  # keep the work's overall brightness; only the unevenness goes
    max_log = np.log(params["maxGain"])
    correction = np.clip(-params["strength"] * field, -max_log, max_log)
    gain = cv2.resize(np.exp(correction).astype(np.float32), (out_w, out_h), cv2.INTER_CUBIC)
    notes.update(
        applied=True,
        strength=params["strength"],
        gainMin=round(float(gain.min()), 3),
        gainMax=round(float(gain.max()), 3),
    )
    return work * gain[..., None], notes
