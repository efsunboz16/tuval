"""S1 — finding the work's edge in the photo (docs/DIGITIZATION.md §4).

Classic v1: candidates come from contours (bilateral → Canny → closing → approxPolyDP) and
from line segments (LSD, grouped into near-horizontal and near-vertical lines, every 2 × 2
combination tried). Each candidate quad is scored by how much of its outline lies on an
edge, and by its area. The winner is refined at full resolution: each side is fitted to
the strongest gradient across it, and the corners are where the fitted sides meet.

The person's corners, when given, always win; this runs only without them.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np

from pipeline.geometry import order_corners, quad_area, quad_is_convex


@dataclass(frozen=True)
class Detection:
    corners: np.ndarray  # (4, 2) TL TR BR BL, photo pixels
    confidence: float  # 0..1: share of the outline on an edge, after refinement
    method: str  # contour | lines | none


def detect(photo: np.ndarray, params: dict[str, Any], surface: str = "paper") -> Detection:
    """The work's quad in an RGB uint8 photo. Falls back to the whole frame (confidence 0).

    Canvas and glass are usually framed (or matted behind glass): the strongest quad is
    then often the frame's outside, and the work is a quad nested within it, with an even
    band of frame all round. Paper is taken to its own edge, a margin or plate mark being
    part of the work.
    """
    h, w = photo.shape[:2]
    scale = min(1.0, params["workLongEdge"] / max(h, w))
    small = cv2.resize(photo, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    edges = edge_map(small, params)
    support = cv2.dilate(edges, np.ones((3, 3), np.uint8))

    candidates = [(q, "contour") for q in contour_quads(edges, params)]
    candidates += [(q, "lines") for q in line_quads(small, params)]
    sh, sw = small.shape[:2]
    scored = [(quad_score(q, support, (sw, sh), params), q, m) for q, m in candidates]
    best, best_score, best_method = None, -1.0, "none"
    for score, quad, method in scored:
        if score > best_score:
            best, best_score, best_method = quad, score, method
    if best is None or best_score < params["minScore"]:
        frame = np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float64)
        return Detection(frame, 0.0, "none")

    if surface in params["insideFrameSurfaces"]:
        for _ in range(params["maxFrameSteps"]):
            inner = [
                (outline_support(q, support), q, m)
                for _, q, m in scored
                if nested_in_frame(q, best, params)
                and outline_support(q, support) >= params["innerMinSupport"]
            ]
            if not inner:
                break
            _, best, best_method = max(inner, key=lambda item: item[0])
            best_method += "+inside"

    corners = best / scale
    if params["refine"]:
        corners = refine(photo, corners, params)
    confidence = outline_support(corners * scale, support)
    return Detection(corners, round(float(confidence), 3), best_method)


def nested_in_frame(inner: np.ndarray, outer: np.ndarray, params: dict[str, Any]) -> bool:
    """`inner` sits inside `outer` with an even band all round, as a work in its frame."""
    contour = outer.astype(np.float32).reshape(-1, 1, 2)
    if any(cv2.pointPolygonTest(contour, (float(x), float(y)), False) <= 0 for x, y in inner):
        return False
    share = quad_area(inner) / quad_area(outer)
    if not params["innerMinShare"] <= share <= params["innerMaxShare"]:
        return False
    gaps = []
    for i in range(4):
        a, b = outer[i], outer[(i + 1) % 4]
        normal = np.array([a[1] - b[1], b[0] - a[0]]) / np.linalg.norm(b - a)
        middle = (inner[i] + inner[(i + 1) % 4]) / 2
        gaps.append(abs(float((middle - a) @ normal)))
    diagonal = float(np.linalg.norm(outer[2] - outer[0]))
    if min(gaps) < params["frameMinGap"] * diagonal:
        return False
    return min(gaps) / max(gaps) >= params["frameEvenness"]


def edge_map(small: np.ndarray, params: dict[str, Any]) -> np.ndarray:
    """Canny on the strongest of the Lab channels' gradients, with fixed thresholds.

    A work can match the wall in lightness and differ in colour (grey drawing, bluish
    wall), or the other way round, so each pixel takes whichever channel changes most.
    Thresholds are on the gradient itself: the work's own strokes must not raise them
    above a faint paper-on-wall edge.
    """
    smooth = cv2.bilateralFilter(small, 7, params["bilateralSigmaColor"], 7)
    lab = cv2.cvtColor(smooth, cv2.COLOR_RGB2LAB).astype(np.int16)
    best_dx = np.zeros(small.shape[:2], np.int16)
    best_dy = np.zeros(small.shape[:2], np.int16)
    best = np.zeros(small.shape[:2], np.float32)
    for index, weight in enumerate(params["labWeights"]):
        channel = (lab[..., index] * weight).astype(np.int16)
        dx = cv2.Sobel(channel, cv2.CV_16S, 1, 0, ksize=3)
        dy = cv2.Sobel(channel, cv2.CV_16S, 0, 1, ksize=3)
        magnitude = np.hypot(dx.astype(np.float32), dy.astype(np.float32))
        stronger = magnitude > best
        best_dx[stronger], best_dy[stronger], best[stronger] = (
            dx[stronger],
            dy[stronger],
            magnitude[stronger],
        )
    return cv2.Canny(best_dx, best_dy, params["cannyLow"], params["cannyHigh"], L2gradient=True)


def contour_quads(edges: np.ndarray, params: dict[str, Any]) -> list[np.ndarray]:
    h, w = edges.shape
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    closed = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel, iterations=2)
    # A border keeps a work that touches the frame edge a closed shape.
    closed = cv2.copyMakeBorder(closed, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=255)
    contours, _ = cv2.findContours(closed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    quads = []
    min_area = params["minAreaShare"] * w * h
    for contour in contours:
        contour = contour - 1
        if cv2.contourArea(contour) < min_area:
            continue
        hull = cv2.convexHull(contour)
        perimeter = cv2.arcLength(hull, True)
        for eps in params["approxEpsilons"]:
            approx = cv2.approxPolyDP(hull, eps * perimeter, True)
            if len(approx) == 4:
                quad = order_corners(approx.reshape(4, 2).astype(np.float64))
                if _plausible(quad, w, h, params):
                    quads.append(quad)
                break
    return quads


def line_quads(small: np.ndarray, params: dict[str, Any]) -> list[np.ndarray]:
    """Quads from the longest near-horizontal and near-vertical line groups."""
    h, w = small.shape[:2]
    lab = cv2.cvtColor(small, cv2.COLOR_RGB2LAB)
    lsd = cv2.createLineSegmentDetector()
    found = []
    # Lightness, and yellow-blue stretched to full range (paper against a cool wall).
    for channel in (lab[..., 0], cv2.normalize(lab[..., 2], None, 0, 255, cv2.NORM_MINMAX)):
        lines = lsd.detect(channel)[0]
        if lines is not None:
            found.append(lines.reshape(-1, 4))
    if not found:
        return []
    segments = np.concatenate(found).astype(np.float64)
    lengths = np.hypot(segments[:, 2] - segments[:, 0], segments[:, 3] - segments[:, 1])
    keep = lengths >= params["minSegmentShare"] * np.hypot(w, h)
    segments, lengths = segments[keep], lengths[keep]
    if len(segments) < 4:
        return []
    angles = np.arctan2(segments[:, 3] - segments[:, 1], segments[:, 2] - segments[:, 0])
    horizontal = np.abs(np.cos(angles)) >= np.abs(np.sin(angles))
    top_k = params["linesPerGroup"]
    rows = _line_groups(segments[horizontal], lengths[horizontal], top_k)
    cols = _line_groups(segments[~horizontal], lengths[~horizontal], top_k)
    quads = []
    for (a, b), (c, d) in itertools.product(
        itertools.combinations(rows, 2), itertools.combinations(cols, 2)
    ):
        points = [_intersect(r, c_) for r in (a, b) for c_ in (c, d)]
        if any(p is None for p in points):
            continue
        quad = order_corners(np.array(points, dtype=np.float64))
        if _plausible(quad, w, h, params):
            quads.append(quad)
    return quads


def _line_groups(segments: np.ndarray, lengths: np.ndarray, top_k: int) -> list[np.ndarray]:
    """Collinear segments merged into lines (a, b, c with ax + by = c), longest first."""
    order = np.argsort(-lengths)
    lines: list[tuple[np.ndarray, float]] = []
    for i in order:
        x1, y1, x2, y2 = segments[i]
        normal = np.array([y1 - y2, x2 - x1])
        normal /= np.linalg.norm(normal)
        offset = normal @ np.array([x1, y1])
        for j, (line, total) in enumerate(lines):
            same_direction = abs(normal @ line[:2]) > np.cos(np.radians(4))
            sign = np.sign(normal @ line[:2])
            if same_direction and abs(sign * offset - line[2]) < 6:
                lines[j] = (line, total + lengths[i])
                break
        else:
            lines.append((np.array([*normal, offset]), float(lengths[i])))
    lines.sort(key=lambda item: -item[1])
    return [line for line, _ in lines[:top_k]]


def _intersect(a: np.ndarray, b: np.ndarray) -> np.ndarray | None:
    m = np.array([a[:2], b[:2]])
    if abs(np.linalg.det(m)) < 1e-6:
        return None
    return np.linalg.solve(m, np.array([a[2], b[2]]))


def _plausible(quad: np.ndarray, w: int, h: int, params: dict[str, Any]) -> bool:
    margin = 0.02 * max(w, h)
    if (quad < -margin).any() or (quad[:, 0] > w + margin).any() or (quad[:, 1] > h + margin).any():
        return False
    if not quad_is_convex(quad):
        return False
    area = quad_area(quad)
    if not params["minAreaShare"] * w * h <= area <= params["maxAreaShare"] * w * h:
        return False
    # Perspective bends right angles, but not past this.
    for i in range(4):
        u = quad[i - 1] - quad[i]
        v = quad[(i + 1) % 4] - quad[i]
        cos = abs(u @ v) / (np.linalg.norm(u) * np.linalg.norm(v) + 1e-9)
        if cos > np.cos(np.radians(params["minCornerAngle"])):
            return False
    return True


def side_samples(a: np.ndarray, b: np.ndarray, step: float = 2.0) -> np.ndarray:
    n = max(2, int(np.linalg.norm(b - a) / step))
    t = np.linspace(0.03, 0.97, n)[:, None]  # corners themselves are often rounded off
    return a + t * (b - a)


def outline_support(quad: np.ndarray, support: np.ndarray, border_credit: float = 0.5) -> float:
    """Share of the outline (per side, the weakest side counting most) lying on an edge."""
    h, w = support.shape
    sides = []
    for i in range(4):
        side = side_samples(quad[i], quad[(i + 1) % 4])
        xs = np.clip(np.round(side[:, 0]).astype(int), 0, w - 1)
        ys = np.clip(np.round(side[:, 1]).astype(int), 0, h - 1)
        inside = (side[:, 0] >= 0) & (side[:, 0] < w) & (side[:, 1] >= 0) & (side[:, 1] < h)
        on_edge = support[ys, xs] > 0
        # A side along (or past) the photo's edge has no edge to find: partial credit only,
        # or any pattern meeting the frame would make a quad.
        sides.append(
            float(
                np.where(
                    inside & (xs > 1) & (ys > 1) & (xs < w - 2) & (ys < h - 2),
                    on_edge,
                    border_credit,
                ).mean()
            )
        )
    return 0.5 * float(np.mean(sides)) + 0.5 * min(sides)


def quad_score(
    quad: np.ndarray, support: np.ndarray, size: tuple[int, int], params: dict[str, Any]
) -> float:
    w, h = size
    area_share = quad_area(quad) / (w * h)
    credit = params["borderSideCredit"]
    return outline_support(quad, support, credit) * area_share ** params["areaWeight"]


def refine(photo: np.ndarray, quad: np.ndarray, params: dict[str, Any]) -> np.ndarray:
    """Fit each side to the strongest gradient across it, then intersect neighbours."""
    grey = cv2.cvtColor(photo, cv2.COLOR_RGB2GRAY).astype(np.float32)
    grey = cv2.GaussianBlur(grey, (0, 0), 1.2)
    gx = cv2.Sobel(grey, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(grey, cv2.CV_32F, 0, 1, ksize=3)
    h, w = grey.shape
    reach = params["refineReach"] * np.hypot(w, h)
    lines = []
    for i in range(4):
        a, b = quad[i], quad[(i + 1) % 4]
        direction = (b - a) / np.linalg.norm(b - a)
        normal = np.array([-direction[1], direction[0]])
        n = max(8, int(np.linalg.norm(b - a) / 4))
        offsets = np.linspace(-reach, reach, max(5, int(2 * reach) + 1))
        found = []
        for t in np.linspace(0.08, 0.92, n):
            base = a + t * (b - a)
            probe = base[None, :] + offsets[:, None] * normal[None, :]
            xs, ys = probe[:, 0], probe[:, 1]
            inside = (xs >= 1) & (xs < w - 1) & (ys >= 1) & (ys < h - 1)
            if inside.sum() < len(offsets) // 2:
                continue
            xi = np.clip(np.round(xs).astype(int), 0, w - 1)
            yi = np.clip(np.round(ys).astype(int), 0, h - 1)
            strength = np.abs(gx[yi, xi] * normal[0] + gy[yi, xi] * normal[1]) * inside
            k = int(np.argmax(strength))
            if strength[k] > params["refineMinGradient"]:
                found.append(probe[k])
        if len(found) < 4:
            lines.append(None)
            continue
        vx, vy, x0, y0 = cv2.fitLine(
            np.array(found, np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01
        ).ravel()
        normal_fit = np.array([-vy, vx], dtype=np.float64)
        lines.append(np.array([*normal_fit, normal_fit @ np.array([x0, y0])]))
    refined = quad.copy()
    for i in range(4):
        before, after = lines[i - 1], lines[i]
        if before is None or after is None:
            continue
        point = _intersect(before, after)
        if point is not None and np.linalg.norm(point - quad[i]) < 2 * reach:
            refined[i] = point
    if not quad_is_convex(refined):
        return quad
    return refined
