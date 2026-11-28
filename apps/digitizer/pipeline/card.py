"""The calibration card beside the work (docs/DIGITIZATION.md §3.8, §4 S4; ROADMAP 9.6c).

Two kinds are looked for in every photo:

- The platform's printable card: grey patches only (printers do not print colours
  faithfully, but black ink on paper is near neutral), with four ArUco markers at its
  corners. The markers give the card's exact place and angle, so its patches are read on
  the card's own plane, and a grid in an artwork is never taken for it.
- An X-Rite ColorChecker 24, found by OpenCV's mcc module; its patches' true colours are
  known (`CHECKER_LINEAR`), so a 3×3 colour matrix can be fitted, not just gains.

The card's layout is defined here once: `card_svg` draws the printable card the web page
serves (apps/web/public/kalibrasyon-karti.svg, `python -m eval.print_card`), and the
detector reads patches at the same places.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

import cv2
import numpy as np
from skimage.color import deltaE_ciede2000, rgb2lab

from pipeline.srgb import LUMA, to_linear, to_srgb

# --- the printable card ---------------------------------------------------------------

CARD_MM = (120.0, 80.0)  # width, height
MARKER_MM = 16.0
MARKER_INSET_MM = 5.0
MARKER_CELLS = 6  # 4 × 4 bits and a one-cell black border
ARUCO_DICTIONARY = cv2.aruco.DICT_4X4_50
MARKER_IDS = (0, 1, 2, 3)  # top left, top right, bottom right, bottom left
PATCH_MM = 20.0
PATCH_GAP_MM = 4.0
PATCH_COLUMNS, PATCH_ROWS = 3, 2
# sRGB grey levels as printed, row by row; 255 is the bare paper.
PATCH_GREYS = (255, 212, 170, 128, 88, 52)


def marker_origins() -> list[tuple[float, float]]:
    """Top-left corner of each marker on the card (mm), in `MARKER_IDS` order."""
    w, h = CARD_MM
    near = MARKER_INSET_MM
    far_x, far_y = w - MARKER_INSET_MM - MARKER_MM, h - MARKER_INSET_MM - MARKER_MM
    return [(near, near), (far_x, near), (far_x, far_y), (near, far_y)]


def marker_corners_mm() -> dict[int, np.ndarray]:
    """Each marker's corners on the card (mm), clockwise from its top left, as ArUco gives."""
    s = MARKER_MM
    return {
        marker: np.array([[x, y], [x + s, y], [x + s, y + s], [x, y + s]], np.float64)
        for marker, (x, y) in zip(MARKER_IDS, marker_origins(), strict=True)
    }


def patch_boxes_mm() -> list[tuple[float, float, float, float]]:
    """(x0, y0, x1, y1) of each patch on the card, row by row."""
    w, h = CARD_MM
    span_x = PATCH_COLUMNS * PATCH_MM + (PATCH_COLUMNS - 1) * PATCH_GAP_MM
    span_y = PATCH_ROWS * PATCH_MM + (PATCH_ROWS - 1) * PATCH_GAP_MM
    x0, y0 = (w - span_x) / 2, (h - span_y) / 2
    boxes = []
    for row in range(PATCH_ROWS):
        for col in range(PATCH_COLUMNS):
            x = x0 + col * (PATCH_MM + PATCH_GAP_MM)
            y = y0 + row * (PATCH_MM + PATCH_GAP_MM)
            boxes.append((x, y, x + PATCH_MM, y + PATCH_MM))
    return boxes


def marker_bits(marker: int) -> np.ndarray:
    """The marker as MARKER_CELLS² cells, True = black."""
    dictionary = cv2.aruco.getPredefinedDictionary(ARUCO_DICTIONARY)
    return cv2.aruco.generateImageMarker(dictionary, marker, MARKER_CELLS) < 128


def _num(value: float) -> str:
    return f"{value:.3f}".rstrip("0").rstrip(".")


def card_svg() -> str:
    """The printable card at its real size (mm), for apps/web/public."""
    w, h = CARD_MM
    cell = MARKER_MM / MARKER_CELLS
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{_num(w)}mm" height="{_num(h)}mm" '
        f'viewBox="0 0 {_num(w)} {_num(h)}">',
        f'<rect x="0" y="0" width="{_num(w)}" height="{_num(h)}" fill="#ffffff" '
        'stroke="#b4b4b4" stroke-width="0.25" stroke-dasharray="1.5 1.5"/>',
    ]
    for marker, (x, y) in zip(MARKER_IDS, marker_origins(), strict=True):
        bits = marker_bits(marker)
        for row in range(MARKER_CELLS):
            col = 0
            while col < MARKER_CELLS:
                if not bits[row, col]:
                    col += 1
                    continue
                run = col
                while run < MARKER_CELLS and bits[row, run]:
                    run += 1
                parts.append(
                    f'<rect x="{_num(x + col * cell)}" y="{_num(y + row * cell)}" '
                    f'width="{_num((run - col) * cell)}" height="{_num(cell)}" fill="#000000"/>'
                )
                col = run
    for grey, (x0, y0, x1, y1) in zip(PATCH_GREYS, patch_boxes_mm(), strict=True):
        if grey == 255:
            continue  # the paper itself
        parts.append(
            f'<rect x="{_num(x0)}" y="{_num(y0)}" width="{_num(x1 - x0)}" '
            f'height="{_num(y1 - y0)}" fill="#{grey:02x}{grey:02x}{grey:02x}"/>'
        )
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def render_card(px_per_mm: float) -> np.ndarray:
    """The card as an sRGB uint8 image, for tests and the synthetic set."""
    w, h = round(CARD_MM[0] * px_per_mm), round(CARD_MM[1] * px_per_mm)
    card = np.full((h, w, 3), 255, np.uint8)
    for grey, (x0, y0, x1, y1) in zip(PATCH_GREYS, patch_boxes_mm(), strict=True):
        a, b = round(x0 * px_per_mm), round(y0 * px_per_mm)
        card[b : round(y1 * px_per_mm), a : round(x1 * px_per_mm)] = grey
    side = round(MARKER_MM * px_per_mm)
    for marker, (x, y) in zip(MARKER_IDS, marker_origins(), strict=True):
        bits = marker_bits(marker).astype(np.uint8)
        image = cv2.resize(bits, (side, side), interpolation=cv2.INTER_NEAREST)
        a, b = round(x * px_per_mm), round(y * px_per_mm)
        card[b : b + side, a : a + side] = np.where(image[..., None] > 0, 0, 255)
    return card


# --- the ColorChecker -----------------------------------------------------------------

# ColorChecker 24 (after November 2014), linear sRGB (D65, Bradford from the chart's D50),
# patch by patch as the chart reads: dark skin … black. From colour-science's
# CCS_COLOURCHECKERS; test_card.py checks them against it.
CHECKER_LINEAR = np.array(
    [
        [0.1737, 0.0788, 0.0529], [0.5598, 0.2774, 0.2109], [0.1042, 0.1889, 0.3289],
        [0.1057, 0.1508, 0.0508], [0.2274, 0.2124, 0.4264], [0.1153, 0.5074, 0.4111],
        [0.7459, 0.2021, 0.0299], [0.0587, 0.1012, 0.3877], [0.5601, 0.0802, 0.1146],
        [0.1092, 0.0420, 0.1381], [0.3328, 0.4974, 0.0426], [0.7710, 0.3579, 0.0204],
        [0.0210, 0.0475, 0.2841], [0.0461, 0.2920, 0.0615], [0.4462, 0.0364, 0.0406],
        [0.8417, 0.5744, 0.0047], [0.5223, 0.0778, 0.2893], [0.0000, 0.2337, 0.3772],
        [0.8795, 0.8850, 0.8342], [0.5845, 0.5922, 0.5845], [0.3577, 0.3671, 0.3653],
        [0.1901, 0.1909, 0.1898], [0.0859, 0.0887, 0.0898], [0.0314, 0.0315, 0.0323],
    ],
    np.float64,
)  # fmt: skip
CHECKER_GREYS = tuple(range(18, 24))  # white … black, the bottom row
# The chart's proportions (mm), for drawing one: 4 × 6 patches on black.
CHECKER_PATCH_MM, CHECKER_GAP_MM, CHECKER_BORDER_MM = 40.0, 7.0, 10.0


def render_checker(px_per_mm: float) -> np.ndarray:
    """A ColorChecker as sRGB uint8, for tests and the synthetic set."""
    step = CHECKER_PATCH_MM + CHECKER_GAP_MM
    w = 2 * CHECKER_BORDER_MM + 6 * step - CHECKER_GAP_MM
    h = 2 * CHECKER_BORDER_MM + 4 * step - CHECKER_GAP_MM
    chart = np.full((round(h * px_per_mm), round(w * px_per_mm), 3), 22, np.uint8)
    srgb = to_srgb(CHECKER_LINEAR.astype(np.float32))
    for index in range(24):
        row, col = divmod(index, 6)
        x0 = CHECKER_BORDER_MM + col * step
        y0 = CHECKER_BORDER_MM + row * step
        a, b = round(x0 * px_per_mm), round(y0 * px_per_mm)
        size = round(CHECKER_PATCH_MM * px_per_mm)
        chart[b : b + size, a : a + size] = srgb[index]
    return chart


# --- finding a card -------------------------------------------------------------------


@dataclass(frozen=True)
class Card:
    kind: Literal["grey", "checker"]
    quad: np.ndarray  # (4, 2) photo pixels, clockwise from the card's top left
    measured: np.ndarray  # (n, 3) linear RGB of each patch as photographed
    usable: np.ndarray  # (n,) bool: not clipped, not too dark, even
    notes: dict[str, Any] = field(default_factory=dict)

    @property
    def reference(self) -> np.ndarray | None:
        """The patches' true linear colours, when known (the ColorChecker)."""
        return CHECKER_LINEAR if self.kind == "checker" else None


def _small(photo: np.ndarray, long_edge: int) -> tuple[np.ndarray, float]:
    h, w = photo.shape[:2]
    scale = min(1.0, long_edge / max(h, w))
    if scale == 1.0:
        return photo, 1.0
    size = (round(w * scale), round(h * scale))
    return cv2.resize(photo, size, interpolation=cv2.INTER_AREA), scale


def _patch_stats(pixels: np.ndarray, params: dict[str, Any]) -> tuple[np.ndarray, bool]:
    """Median linear colour of a patch's sRGB pixels, and whether it can be trusted."""
    flat = pixels.reshape(-1, 3)
    clipped = float((flat.max(axis=1) >= params["clipLevel"]).mean())
    linear = to_linear(flat)
    colour = np.median(linear, axis=0).astype(np.float64)
    lum = linear @ LUMA
    median = float(np.median(lum))
    spread = 1.4826 * float(np.median(np.abs(lum - median))) / max(median, 1e-6)
    usable = (
        clipped <= params["maxClipped"]
        and median >= params["minPatchLuminance"]
        and spread <= params["maxPatchSpread"]
    )
    return colour, usable


def find_grey_card(photo: np.ndarray, params: dict[str, Any]) -> Card | None:
    """The printable card, by its ArUco markers."""
    small, scale = _small(photo, params["markerLongEdge"])
    grey = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    detector_params = cv2.aruco.DetectorParameters()
    detector_params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    detector = cv2.aruco.ArucoDetector(
        cv2.aruco.getPredefinedDictionary(ARUCO_DICTIONARY), detector_params
    )
    corners, ids, _ = detector.detectMarkers(grey)
    if ids is None:
        return None
    on_card = marker_corners_mm()
    src, dst, seen = [], [], set()
    for found, marker in zip(corners, ids.ravel(), strict=True):
        marker = int(marker)
        if marker not in on_card or marker in seen:
            continue  # someone else's marker, or a second card: the first one counts
        seen.add(marker)
        src.append(on_card[marker])
        dst.append(found.reshape(4, 2) / scale)
    if len(seen) < params["minMarkers"]:
        return None
    src_pts, dst_pts = np.concatenate(src), np.concatenate(dst)
    homography, _ = cv2.findHomography(src_pts, dst_pts, 0)
    if homography is None:
        return None
    projected = cv2.perspectiveTransform(src_pts[None], homography)[0]
    error = float(np.linalg.norm(projected - dst_pts, axis=1).max())
    marker_px = float(np.mean([np.linalg.norm(d[1] - d[0]) for d in dst]))
    if error > params["maxMarkerError"] * marker_px:
        return None  # markers that do not lie on one flat card

    w, h = CARD_MM
    outline = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float64)
    quad = cv2.perspectiveTransform(outline[None], homography)[0]
    # Read the patches on the card's plane, at about the photo's own resolution.
    ppm = float(np.clip(marker_px / MARKER_MM, 1.0, params["maxPxPerMm"]))
    to_card = np.diag([ppm, ppm, 1.0]) @ np.linalg.inv(homography)
    plane = cv2.warpPerspective(
        photo, to_card, (round(w * ppm), round(h * ppm)), flags=cv2.INTER_LINEAR
    )
    inset = params["patchInset"] * PATCH_MM
    measured, usable = [], []
    for x0, y0, x1, y1 in patch_boxes_mm():
        a, b = round((x0 + inset) * ppm), round((y0 + inset) * ppm)
        c, d = round((x1 - inset) * ppm), round((y1 - inset) * ppm)
        colour, ok = _patch_stats(plane[b:d, a:c], params)
        measured.append(colour)
        usable.append(ok)
    return Card(
        "grey",
        quad,
        np.array(measured),
        np.array(usable),
        {"markers": len(seen), "pxPerMm": round(ppm, 2)},
    )


def patch_lab(linear: np.ndarray) -> np.ndarray:
    """CIELAB of linear RGB patch colours."""
    srgb = np.clip(linear, 0.0, 1.0)
    srgb = np.where(srgb <= 0.0031308, srgb * 12.92, 1.055 * np.power(srgb, 1 / 2.4) - 0.055)
    return rgb2lab(srgb.reshape(-1, 1, 3)).reshape(-1, 3)


def patch_delta_e(measured: np.ndarray, reference: np.ndarray) -> float:
    """Mean CIEDE2000 between two sets of linear patch colours."""
    return float(np.mean(deltaE_ciede2000(patch_lab(measured), patch_lab(reference))))


def checker_exposure(measured: np.ndarray, greys: np.ndarray) -> float:
    """The factor that brings the photo's greys to the chart's grey luminance."""
    seen = float((measured[greys] @ LUMA).sum())
    return float((CHECKER_LINEAR[greys] @ LUMA).sum()) / max(seen, 1e-9)


def checker_plausible(
    measured: np.ndarray, usable: np.ndarray, params: dict[str, Any]
) -> tuple[bool, dict[str, Any]]:
    """Whether what mcc found reads like a ColorChecker: its greys step down from white to
    black, and one 3×3 matrix brings every patch close to its known colour. A tiled floor
    or a grid in a painting has squares, but not these colours in this order."""
    greys = usable & np.isin(np.arange(24), CHECKER_GREYS)
    if greys.sum() < params["checkerMinGreys"] or usable.sum() < params["checkerMinPatches"]:
        return False, {"reason": "too few patches"}
    lum = measured[greys] @ LUMA
    steps = lum[:-1] / np.maximum(lum[1:], 1e-9)
    if steps.min() < params["checkerGreyStep"]:
        return False, {"reason": "greys out of order", "greyStep": round(float(steps.min()), 2)}
    seen = measured * checker_exposure(measured, greys)
    solved, *_ = np.linalg.lstsq(seen[usable], CHECKER_LINEAR[usable], rcond=None)
    fit = patch_delta_e(seen[usable] @ solved, CHECKER_LINEAR[usable])
    notes = {"fitDeltaE": round(fit, 2), "greyStep": round(float(steps.min()), 2)}
    if fit > params["checkerMaxFitDeltaE"]:
        return False, {**notes, "reason": "colours unlike a ColorChecker"}
    return True, notes


def find_checker(photo: np.ndarray, params: dict[str, Any]) -> Card | None:
    """A ColorChecker 24, by OpenCV's mcc detector."""
    small, scale = _small(photo, params["checkerLongEdge"])
    detector = cv2.mcc.CCheckerDetector_create()
    detector.setColorChartType(cv2.mcc.MCC24)
    if not detector.process(cv2.cvtColor(small, cv2.COLOR_RGB2BGR), 1):
        return None
    checker = detector.getBestColorChecker()
    box = np.asarray(checker.getBox(), np.float64).reshape(4, 2) / scale
    # Per patch and channel: pixel count, mean, standard deviation, max, min (sRGB).
    stats = np.asarray(checker.getChartsRGB(), np.float64).reshape(24, 3, 5)
    srgb = np.clip(np.round(stats[:, :, 1]), 0, 255).astype(np.uint8)
    measured = to_linear(srgb).astype(np.float64)
    clipped = stats[:, :, 3].max(axis=1) >= params["clipLevel"]
    lum = measured @ LUMA.astype(np.float64)
    spread = stats[:, :, 2].max(axis=1) / np.maximum(stats[:, :, 1].max(axis=1), 1.0)
    usable = (
        ~clipped & (lum >= params["minPatchLuminance"]) & (spread <= params["maxCheckerSpread"])
    )
    plausible, notes = checker_plausible(measured, usable, params)
    if not plausible:
        return None
    return Card("checker", box, measured, usable, notes)


def find_card(photo: np.ndarray, params: dict[str, Any]) -> Card | None:
    """The printable card first (its markers are unmistakable), else a ColorChecker."""
    if not params["enabled"]:
        return None
    return find_grey_card(photo, params) or (
        find_checker(photo, params) if params["checker"] else None
    )


def share_inside(card: np.ndarray, work: np.ndarray) -> float:
    """How much of the card's area lies inside the work's quad."""
    area, _ = cv2.intersectConvexConvex(
        card.astype(np.float32).reshape(-1, 1, 2), work.astype(np.float32).reshape(-1, 1, 2)
    )
    own = abs(cv2.contourArea(card.astype(np.float32)))
    return float(area) / own if own > 0 else 0.0


def grown(quad: np.ndarray, factor: float) -> np.ndarray:
    """The quad scaled about its centre: the card with its margin and shadow."""
    centre = quad.mean(axis=0)
    return centre + (quad - centre) * factor
