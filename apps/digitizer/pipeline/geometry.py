"""S2 — perspective correction (docs/DIGITIZATION.md §4). Shared by the service and eval/."""

from __future__ import annotations

from typing import Literal

import cv2
import numpy as np

AspectSource = Literal["user", "camera", "quad"]


def frame_quad(width: int, height: int) -> np.ndarray:
    """The whole frame as a quad: TL TR BR BL."""
    return np.array([[0, 0], [width, 0], [width, height], [0, height]], dtype=np.float64)


class QuadInvalidError(ValueError):
    """The corners given do not outline a work inside the photo."""


# Handles may sit a little outside the photo (the app lets them reach the edge).
QUAD_TOLERANCE = 0.02
MIN_QUAD_AREA = 0.01


def check_quad(quad: np.ndarray, width: int, height: int) -> None:
    """A convex TL TR BR BL quad inside the photo, covering at least 1% of it."""
    q = np.asarray(quad, dtype=np.float64)
    if q.shape != (4, 2) or not np.isfinite(q).all():
        raise QuadInvalidError("expected four [x, y] corners")
    dx, dy = width * QUAD_TOLERANCE, height * QUAD_TOLERANCE
    if (q[:, 0] < -dx).any() or (q[:, 0] > width + dx).any():
        raise QuadInvalidError("a corner is outside the photo")
    if (q[:, 1] < -dy).any() or (q[:, 1] > height + dy).any():
        raise QuadInvalidError("a corner is outside the photo")
    edges = np.roll(q, -1, axis=0) - q
    turns = (
        edges[:, 0] * np.roll(edges, -1, axis=0)[:, 1]
        - edges[:, 1] * np.roll(edges, -1, axis=0)[:, 0]
    )
    # Clockwise in image coordinates (y down) means every turn is positive.
    if not (turns > 0).all():
        raise QuadInvalidError("corners must go TL, TR, BR, BL and outline a convex shape")
    area = 0.5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
    if area < MIN_QUAD_AREA * width * height:
        raise QuadInvalidError("the corners outline too small an area")


def output_size(quad: np.ndarray, max_edge: int) -> tuple[int, int]:
    """(width, height) as the app computes it: the longer of each pair of opposite sides."""
    tl, tr, br, bl = np.asarray(quad, dtype=np.float64)
    width = max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl))
    height = max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr))
    scale = min(1.0, max_edge / max(width, height))
    return max(1, round(width * scale)), max(1, round(height * scale))


def sized_output(
    quad: np.ndarray, max_edge: int, physical_size: tuple[float, float] | None
) -> tuple[tuple[int, int], AspectSource]:
    """Output (width, height) and where its aspect ratio came from.

    A size the person typed (height, width in cm) wins: a photo taken at an angle cannot
    show the true ratio. The long edge stays what the quad gives, capped at `max_edge`.
    """
    width, height = output_size(quad, max_edge)
    if physical_size is None:
        return (width, height), "quad"
    h_cm, w_cm = physical_size
    long_edge = max(width, height)
    if w_cm >= h_cm:
        return (long_edge, max(1, round(long_edge * h_cm / w_cm))), "user"
    return (max(1, round(long_edge * w_cm / h_cm)), long_edge), "user"


def warp_quad(photo: np.ndarray, quad: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    width, height = size
    target = np.array([[0, 0], [width, 0], [width, height], [0, height]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(np.asarray(quad, dtype=np.float32), target)
    return cv2.warpPerspective(photo, matrix, (width, height), flags=cv2.INTER_LANCZOS4)
