"""S1 — finding the work's edge in the photo (docs/DIGITIZATION.md §4).

Classic v1: candidates come from contours (bilateral → Canny → closing → approxPolyDP) and
from line segments (LSD, grouped into near-horizontal and near-vertical lines, every 2 × 2
combination tried). Each candidate quad is scored by how much of its outline lies on an
edge, and by its area. The winner is refined at full resolution: each side is fitted to
the strongest gradient across it, and the corners are where the fitted sides meet.

A work is often photographed on something plain: a white sheet or board, a mat, a wall,
a page on a screen. That plain backdrop has a strong outline of its own and is often the
winner. So the winner's inside is checked: if a band along its edge is one even colour,
that colour is flooded inwards (the next best candidates are tried too, as the backdrop's
own quad is not always the winner) (neighbour by neighbour, so smooth light falloff passes and
the work's edge stops it), and a quad-shaped region left over is taken as the work.

The person's corners, when given, always win; this runs only without them. The phone's
live detection (ROADMAP 9.6a) is a suggestion instead: it says which quad, the full-size
photo says exactly where. Candidates covering much the same area as the suggestion (by
overlap, not corner distance: a preview's corners are a few percent off, and the closest
candidate to them is often a rougher one) get a bonus, and keep their order among
themselves; only candidates whose outline is about as well traced as the winner's, as
a preview quad on a pattern had pulled crisp winners onto vaguer edges. The suggestion
itself never becomes a candidate: fitted to the edges from a few percent away, a side
latches onto a painting's own strokes, and measured on the evaluation sets that made
results worse. The steps after (a plain backdrop round the work, refinement) apply to the
winner either way.

When the result and the suggestion hardly cover the same area (1.6.0, ROADMAP 12.3a), one
of them is wrong: in the phone rehearsal a notebook or a laptop beside a dim book won, and
the camera had the book. Taking a candidate near the suggestion instead did not help: the
rehearsal's suggestions were loose and the candidates near them were not the book either,
and on the evaluation sets the disagreements came after the winner (one agreeing with the
suggestion) stepped onto a plain backdrop. So the result is kept but its confidence drops
below S8's threshold: the person is told to check the corners instead of "looks good" on
a work cut in half. A wrong suggestion with a right result gets the same warning; the
evaluation sets count how often (DIGITIZATION.md §4, S1 note).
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
    method: str  # contour | lines | none, "+inside" / "+plain" when stepped inwards
    # With "+plain": the backdrop's quad. On paper that may be the sheet, whose blank
    # margin belongs to the work; the person chooses ("Kenar boşluğunu dahil et").
    outer: np.ndarray | None = None
    # With a suggestion (1.6.0): how much the result covers the same area as the camera's
    # quad (intersection over union); None without one.
    suggestion_overlap: float | None = None


def detect(
    photo: np.ndarray,
    params: dict[str, Any],
    surface: str = "paper",
    suggestion: np.ndarray | None = None,
    avoid: np.ndarray | None = None,
    learned: np.ndarray | None = None,
    learned_confidence: float = 0.0,
) -> Detection:
    """The work's quad in an RGB uint8 photo. Falls back to the whole frame (confidence 0).

    `learned` is the segmentation model's quad (ROADMAP 9.7, pipeline/segment.py) and
    `learned_confidence` how well a quad fits its mask. When the model is sure, only
    candidates covering the same area compete, and with none of them its own quad is
    fitted to the edges; when it is unsure, the candidates it agrees with get a bonus.
    Without one where nothing passes `minScore`, it stands in for the whole frame.

    `avoid` is a calibration card's quad (ROADMAP 9.6c): a candidate that is mostly the
    card is not the work. One that holds the card is kept: S4 checks the card is outside.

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
    card = None if avoid is None else np.asarray(avoid, dtype=np.float64) * scale

    def is_card(quad: np.ndarray) -> bool:
        return card is not None and overlap(quad, card, (sw, sh)) >= params["avoidOverlap"]

    candidates = [(q, m) for q, m in candidates if not is_card(q)]
    lab = _lab(small) if params.get("sideEvidence", False) else None  # 1.2.0 on
    scored = [(quad_score(q, support, (sw, sh), params, lab), q, m) for q, m in candidates]
    if suggestion is not None and scored:
        hint = order_corners(suggestion * scale)
        bonus = params["suggestBonus"]
        # Only a candidate whose outline the edges trace about as well as the winner's is
        # helped: two works side by side are both sharp and the camera says which, but a
        # preview quad on a pattern had pulled a crisp winner onto a vaguer edge.
        top = max(scored, key=lambda item: item[0])[1]
        floor = params.get("suggestKeepOutline", 0.0) * outline_support(top, support)
        close = [
            overlap(q, hint, (sw, sh)) >= params["suggestOverlap"]
            and outline_support(q, support) >= floor
            for _, q, _ in scored
        ]
        scored = [
            (score * bonus if is_close else score, q, m + "+suggested" if is_close else m)
            for (score, q, m), is_close in zip(scored, close, strict=True)
        ]
    use_learned = learned is not None and "learnedOverlap" in params  # 1.5.0 on
    trusted = use_learned and learned_confidence >= params["learnedTrust"]
    mine = None if learned is None else order_corners(np.asarray(learned, dtype=np.float64) * scale)
    if use_learned:
        near = [overlap(q, mine, (sw, sh)) >= params["learnedOverlap"] for _, q, _ in scored]
        if trusted:
            scored = [
                (sc, q, m + "+learned") for (sc, q, m), n in zip(scored, near, strict=True) if n
            ]
            if not scored:
                return _fit_quad(photo, learned, support, scale, params, "learnedReach", "learned")
        else:
            bonus = params["learnedBonus"]
            scored = [
                (sc * bonus if n else sc, q, m + "+learned" if n else m)
                for (sc, q, m), n in zip(scored, near, strict=True)
            ]
    best, best_score, best_method = None, -1.0, "none"
    for score, quad, method in scored:
        if score > best_score:
            best, best_score, best_method = quad, score, method
    # The side evidence ranks the candidates; whether any is a work at all is judged on
    # the outline and area alone, on the scale `minScore` was set for.
    if best is None or quad_score(best, support, (sw, sh), params) < params["minScore"]:
        if use_learned and learned_confidence >= params["learnedMinConfidence"]:
            return _fit_quad(photo, learned, support, scale, params, "learnedReach", "learned")
        if suggestion is not None:
            # Nothing found here, but the camera saw a quad: better than the whole frame.
            return _from_suggestion(photo, suggestion, support, scale, params)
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

    outer = None
    if params["insidePlain"]:
        # The winner first, then the next candidates: the backdrop's own quad is not always
        # the winner (a strip of desk or taskbar can make a bigger quad score higher).
        ranked = [(best, best_method)] + [
            (q, m)
            for _, q, m in sorted(scored, key=lambda item: -item[0])[: params["plainCandidates"]]
            if q is not best
        ]
        for candidate, method in ranked:
            on_plain = inner_on_plain(small, candidate, params)
            # With a model sure of the work, a step inwards (a print's paper margin) must
            # find a picture parallel to the sheet: on a plain stretch inside a work the
            # flood once left a skewed tenth of the picture.
            if (
                trusted
                and on_plain is not None
                and _skew(on_plain, candidate) > params["learnedPlainSkew"]
            ):
                on_plain = None
            if on_plain is not None and not is_card(on_plain):
                outer = candidate / scale
                best, best_method = on_plain, method + "+plain"
                break

    corners = best / scale
    if params["refine"]:
        corners = refine(photo, corners, params)
        if outer is not None:
            outer = refine(photo, outer, params)
    confidence = outline_support(corners * scale, support)
    agreement = None
    if suggestion is not None and "suggestDisagree" in params:  # 1.6.0 on
        hint = order_corners(np.asarray(suggestion, dtype=np.float64) * scale)
        agreement = round(overlap(corners * scale, hint, (sw, sh)), 3)
        # The camera saw the work somewhere else: one of the two is wrong, and a crisp
        # neighbour (a notebook, a laptop, a table edge) often beats a dim work's own
        # outline here. The result stands, but not as certain: S8 says to check the corners.
        if agreement < params["suggestDisagree"]:
            confidence = min(confidence, params["suggestDisagreeConfidence"])
    return Detection(corners, round(float(confidence), 3), best_method, outer, agreement)


def _lab(small: np.ndarray) -> np.ndarray:
    lab = cv2.cvtColor(small, cv2.COLOR_RGB2LAB).astype(np.float32)
    lab[..., 0] *= 100 / 255
    lab[..., 1:] -= 128
    return lab


def inner_on_plain(
    small: np.ndarray, outer: np.ndarray, params: dict[str, Any]
) -> np.ndarray | None:
    """The work's quad inside `outer` when `outer` is a plain backdrop around it, else None."""
    sh, sw = small.shape[:2]
    poly = np.zeros((sh, sw), np.uint8)
    cv2.fillConvexPoly(poly, np.round(outer).astype(np.int32), 1)
    diagonal = float(np.linalg.norm(outer[2] - outer[0]))
    reach = max(2, round(params["plainRingShare"] * diagonal))
    core = cv2.erode(poly, np.ones((2 * reach + 1, 2 * reach + 1), np.uint8))
    ring = (cv2.erode(poly, np.ones((5, 5), np.uint8)) == 1) & (core == 0)
    if ring.sum() < 50:
        return None

    lab = _lab(small)
    reference = np.median(lab[ring], axis=0)
    distance = np.linalg.norm(lab - reference, axis=2)
    spread = 1.4826 * float(np.median(distance[ring]))
    limit = np.clip(params["plainSpreadFactor"] * spread, *params["plainDistance"])
    similar = distance < float(limit)
    if float(similar[ring].mean()) < params["plainMinShare"]:
        return None  # the band is not one colour: no plain backdrop here

    # Flood the backdrop from the band. Neighbour to neighbour: falloff passes, edges stop it.
    lab8 = cv2.cvtColor(cv2.bilateralFilter(small, 7, 20, 5), cv2.COLOR_RGB2LAB)
    mask = np.pad(1 - poly, 1, constant_values=1)
    tolerance = (params["plainFloodTolerance"],) * 3
    seeds = np.argwhere(ring & similar)
    for y, x in seeds[:: max(1, len(seeds) // 400)]:
        if mask[y + 1, x + 1]:
            continue
        flags = 4 | cv2.FLOODFILL_MASK_ONLY | (255 << 8)
        cv2.floodFill(lab8, mask, (int(x), int(y)), 0, tolerance, tolerance, flags)
    rest = ((poly == 1) & (mask[1:-1, 1:-1] != 255)).astype(np.uint8)
    rest = cv2.morphologyEx(rest, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(rest)
    if count < 2:
        return None
    largest = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    contours, _ = cv2.findContours(
        (labels == largest).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
    )
    hull = cv2.convexHull(max(contours, key=cv2.contourArea))
    hull_area = float(cv2.contourArea(hull))
    low, high = params["plainAreaShare"]
    if not low <= hull_area / quad_area(outer) <= high:
        return None
    for epsilon in params["approxEpsilons"]:
        approx = cv2.approxPolyDP(hull, epsilon * cv2.arcLength(hull, True), True)
        if len(approx) == 4:
            quad = order_corners(approx.reshape(4, 2).astype(np.float64))
            break
    else:
        return None
    # A quad, not a blob: a drawing loose on its paper keeps the paper (the margin is the work's).
    if not quad_is_convex(quad) or quad_area(quad) < params["plainMinQuadFill"] * hull_area:
        return None
    if hull_area < params["plainMinQuadFill"] * quad_area(quad):
        return None
    return quad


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
    if params.get("sideEvidence", False):
        # 1.2.0: a line's place in its group by length times the colour change across it.
        # Grain and tile joints are long but the same colour on both sides; without this
        # they fill every place and the work's own sides never become candidates.
        floor = params["lineContrastFloor"]
        lengths = lengths * (floor + (1 - floor) * _segment_contrast(small, segments, params))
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


def _segment_contrast(
    small: np.ndarray, segments: np.ndarray, params: dict[str, Any]
) -> np.ndarray:
    """0..1 per segment: the Lab difference between its two sides (`contrastReach` of the
    diagonal away), up to `fullContrast`."""
    h, w = small.shape[:2]
    lab = _lab(small)
    reach = params["contrastReach"] * float(np.hypot(w, h))
    a, b = segments[:, :2], segments[:, 2:]
    length = np.linalg.norm(b - a, axis=1, keepdims=True)
    u = (b - a) / np.maximum(length, 1e-9)
    normal = np.stack([-u[:, 1], u[:, 0]], axis=1)
    t = np.linspace(0.1, 0.9, 9)[None, :, None]
    points = a[:, None, :] + t * (b - a)[:, None, :]
    inner = np.round(points + reach * normal[:, None, :]).astype(int)
    outer = np.round(points - reach * normal[:, None, :]).astype(int)
    inner[..., 0] = np.clip(inner[..., 0], 0, w - 1)
    inner[..., 1] = np.clip(inner[..., 1], 0, h - 1)
    outer[..., 0] = np.clip(outer[..., 0], 0, w - 1)
    outer[..., 1] = np.clip(outer[..., 1], 0, h - 1)
    diff = lab[inner[..., 1], inner[..., 0]] - lab[outer[..., 1], outer[..., 0]]
    return np.clip(np.linalg.norm(diff, axis=2).mean(axis=1) / params["fullContrast"], 0, 1)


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
    quad: np.ndarray,
    support: np.ndarray,
    size: tuple[int, int],
    params: dict[str, Any],
    lab: np.ndarray | None = None,
) -> float:
    w, h = size
    area_share = quad_area(quad) / (w * h)
    credit = params["borderSideCredit"]
    score = outline_support(quad, support, credit) * area_share ** params["areaWeight"]
    if lab is not None:
        score *= side_evidence(quad, support, lab, params)
    return score


def side_evidence(
    quad: np.ndarray, support: np.ndarray, lab: np.ndarray, params: dict[str, Any]
) -> float:
    """0..1 for the four sides together (1.2.0): each side's colour difference across it,
    up to `fullContrast` (ΔE-like, Lab), less the edge support where it runs on past its
    corners. A wood grain line or a tile joint is thin, the same colour on both sides, and
    runs on; a work's side divides two colours and stops at the corner. The same evidence
    as the camera's live detection (apps/mobile/src/features/camera/quad-detect.ts)."""
    h, w = support.shape
    reach = params["contrastReach"] * float(np.hypot(w, h))
    total = 0.0
    for i in range(4):
        a, b = quad[i], quad[(i + 1) % 4]
        length = float(np.linalg.norm(b - a))
        if length < 1:
            return 0.0
        u = (b - a) / length
        normal = np.array([-u[1], u[0]])  # TL TR BR BL turn clockwise: inside is this way
        points = a + np.linspace(0.1, 0.9, max(4, int(length / 3)))[:, None] * (b - a)
        inner = np.round(points + reach * normal).astype(int)
        outer = np.round(points - reach * normal).astype(int)
        ok = (
            (inner[:, 0] >= 0)
            & (inner[:, 0] < w)
            & (inner[:, 1] >= 0)
            & (inner[:, 1] < h)
            & (outer[:, 0] >= 0)
            & (outer[:, 0] < w)
            & (outer[:, 1] >= 0)
            & (outer[:, 1] < h)
        )
        if ok.sum() < len(points) / 2:
            side = 0.5  # along the photo's edge: no outside to compare with
        else:
            diff = lab[inner[ok, 1], inner[ok, 0]] - lab[outer[ok, 1], outer[ok, 0]]
            side = min(1.0, float(np.linalg.norm(diff, axis=1).mean()) / params["fullContrast"])
        overrun = max(2, int(params["overrunShare"] * length))
        steps = np.arange(1, overrun + 1)[:, None]
        past = np.round(np.concatenate([a - steps * u, b + steps * u])).astype(int)
        inside = (past[:, 0] > 1) & (past[:, 0] < w - 2) & (past[:, 1] > 1) & (past[:, 1] < h - 2)
        if inside.any():
            on = support[past[inside, 1], past[inside, 0]] > 0
            side *= 1 - params["overrunPenalty"] * float(on.mean())
        total += side
    return total / 4


def _from_suggestion(
    photo: np.ndarray,
    suggestion: np.ndarray,
    support: np.ndarray,
    scale: float,
    params: dict[str, Any],
) -> Detection:
    """The camera's quad when the pipeline found none of its own (1.2.0): fitted to the
    edges near it at full size (within `suggestReach` of the diagonal, then the usual
    reach), or taken as it is when fitting finds nothing better."""
    return _fit_quad(photo, suggestion, support, scale, params, "suggestReach", "suggested")


def _skew(inner: np.ndarray, outer: np.ndarray) -> float:
    """How far `inner` is from a rectangle parallel to `outer`, seen square-on: the
    largest corner distance to its own bounding box, as a share of the outer's side."""
    square = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float32)
    to_square = cv2.getPerspectiveTransform(order_corners(outer).astype(np.float32), square)
    seen = cv2.perspectiveTransform(order_corners(inner).astype(np.float32)[None], to_square)[0]
    (x0, y0), (x1, y1) = seen.min(axis=0), seen.max(axis=0)
    box = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
    return float(np.linalg.norm(seen - box, axis=1).max())


def _fit_quad(
    photo: np.ndarray,
    given: np.ndarray,
    support: np.ndarray,
    scale: float,
    params: dict[str, Any],
    reach: str,
    method: str,
) -> Detection:
    """A quad from elsewhere (the camera, the model) fitted to the edges near it."""
    quad = order_corners(np.asarray(given, dtype=np.float64))
    fitted = refine(photo, quad, {**params, "refineReach": params[reach]})
    fitted = refine(photo, fitted, params)
    before = outline_support(quad * scale, support)
    after = outline_support(fitted * scale, support)
    corners, confidence = (fitted, after) if after >= before else (quad, before)
    return Detection(corners, round(float(confidence), 3), method)


def overlap(a: np.ndarray, b: np.ndarray, size: tuple[int, int]) -> float:
    """Intersection over union of two quads, drawn on a quarter-size grid."""
    w, h = size
    grid = (max(1, h // 4), max(1, w // 4))
    masks = []
    for quad in (a, b):
        mask = np.zeros(grid, np.uint8)
        cv2.fillConvexPoly(mask, np.round(quad / 4).astype(np.int32), 1)
        masks.append(mask.astype(bool))
    union = int((masks[0] | masks[1]).sum())
    return float((masks[0] & masks[1]).sum()) / union if union else 0.0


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
