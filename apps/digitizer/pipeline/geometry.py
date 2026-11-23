"""S2 — perspective correction (docs/DIGITIZATION.md §4). Shared by the service and eval/."""

from __future__ import annotations

from typing import Any, Literal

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


def order_corners(points: np.ndarray) -> np.ndarray:
    """Any four points as TL TR BR BL: sorted by angle around the centre, TL nearest the origin."""
    p = np.asarray(points, dtype=np.float64).reshape(4, 2)
    centre = p.mean(axis=0)
    p = p[np.argsort(np.arctan2(p[:, 1] - centre[1], p[:, 0] - centre[0]))]
    start = int(np.argmin(p.sum(axis=1)))
    return np.roll(p, -start, axis=0)


def quad_area(quad: np.ndarray) -> float:
    q = np.asarray(quad, dtype=np.float64)
    return 0.5 * abs(
        float(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
    )


def quad_is_convex(quad: np.ndarray) -> bool:
    q = np.asarray(quad, dtype=np.float64)
    edges = np.roll(q, -1, axis=0) - q
    nxt = np.roll(edges, -1, axis=0)
    turns = edges[:, 0] * nxt[:, 1] - edges[:, 1] * nxt[:, 0]
    return bool((turns > 0).all())


def camera_aspect(
    quad: np.ndarray, width: int, height: int, focal_range: tuple[float, float]
) -> tuple[float, float] | None:
    """(width / height of the real rectangle, focal length in pixels), or None.

    Zhang & He, "Whiteboard scanning and image enhancement" (2007): a rectangle seen by a
    pinhole camera (principal point at the photo's centre, square pixels) fixes both the
    focal length and its own aspect ratio, unless two sides are parallel in the photo.
    """
    u0, v0 = width / 2, height / 2
    tl, tr, br, bl = np.asarray(quad, dtype=np.float64)
    m1, m2, m3, m4 = (np.array([x - u0, y - v0, 1.0]) for x, y in (tl, tr, bl, br))
    k2 = np.dot(np.cross(m1, m4), m3) / np.dot(np.cross(m2, m4), m3)
    k3 = np.dot(np.cross(m1, m4), m2) / np.dot(np.cross(m3, m4), m2)
    n2 = k2 * m2 - m1
    n3 = k3 * m3 - m1
    denominator = n2[2] * n3[2]
    if abs(denominator) < 1e-9:
        return None  # sides parallel: the photo was taken straight on
    f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / denominator
    if not np.isfinite(f2) or f2 <= 0:
        return None
    f = float(np.sqrt(f2))
    long_side = max(width, height)
    if not focal_range[0] * long_side <= f <= focal_range[1] * long_side:
        return None  # an implausible lens: the quad is too noisy to trust
    a_inv = np.diag([1 / f, 1 / f, 1.0])
    ratio2 = np.sum((a_inv @ n2) ** 2) / np.sum((a_inv @ n3) ** 2)
    return float(np.sqrt(ratio2)), f


def sized_output(
    quad: np.ndarray,
    max_edge: int,
    physical_size: tuple[float, float] | None,
    photo_size: tuple[int, int] | None = None,
    params: dict[str, Any] | None = None,
) -> tuple[tuple[int, int], AspectSource, dict[str, Any]]:
    """Output (width, height), where its aspect ratio came from, and notes for the record.

    Priority (docs/DIGITIZATION.md §4 S2): the size the person typed (height, width in cm),
    then the ratio the camera geometry gives, then the quad's own sides. The long edge
    stays what the quad gives, capped at `max_edge`.
    """
    width, height = output_size(quad, max_edge)
    long_edge = max(width, height)
    quad_ratio = width / height
    notes: dict[str, Any] = {"quadRatio": round(quad_ratio, 4)}

    camera = None
    if photo_size is not None and params is not None:
        camera = camera_aspect(quad, *photo_size, tuple(params["focalRange"]))
        if camera is not None:
            notes["cameraRatio"] = round(camera[0], 4)
            notes["focalPx"] = round(camera[1], 1)

    typed = None
    if physical_size is not None:
        h_cm, w_cm = physical_size
        typed = w_cm / h_cm
        seen = camera[0] if camera is not None else quad_ratio
        # Height and width typed the wrong way round: the photo clearly shows the other one.
        if (typed - 1) * (seen - 1) < 0 and abs(np.log(1 / typed / seen)) < np.log(1.2):
            typed = 1 / typed
            notes["sizeSwapped"] = True
        # A typed size far from what the photo shows is a typo or a wrong quad: forcing it
        # would squash the work. The photo's own ratio is used, and the record says why.
        limit = (params or {}).get("userMaxDeviation")
        if limit is not None and abs(np.log(typed / seen)) > np.log(limit):
            notes["sizeIgnored"] = round(typed, 4)
            typed = None

    ratio: float
    source: AspectSource
    if typed is not None:
        ratio, source = typed, "user"
    elif camera is not None:
        ratio, source = camera[0], "camera"
    else:
        return (width, height), "quad", notes

    if ratio >= 1:
        size = (long_edge, max(1, round(long_edge / ratio)))
    else:
        size = (max(1, round(long_edge * ratio)), long_edge)
    return size, source, notes


def warp_quad(photo: np.ndarray, quad: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    width, height = size
    target = np.array([[0, 0], [width, 0], [width, height], [0, height]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(np.asarray(quad, dtype=np.float32), target)
    return cv2.warpPerspective(photo, matrix, (width, height), flags=cv2.INTER_LANCZOS4)
