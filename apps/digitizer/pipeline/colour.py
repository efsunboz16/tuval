"""S4 — colour and white balance (docs/DIGITIZATION.md §4).

In order of trust:
1. A calibration card beside the work (ROADMAP 9.6c, pipeline/card.py). The printable
   card's grey patches give gains; a ColorChecker's known colours give a 3×3 matrix, kept
   only when it brings the patches closer than gains do. A measured matrix may restore
   saturation the camera lost: that is the card's truth, not a guess, unlike the cues
   below, which never raise saturation.
2. A blank paper edge or passepartout: a bright, even band around the work is taken as
   (nearly) neutral, and the cast that tints it is taken off the whole work.
3. The wall around the work, when its colour is one light could give a white wall: on the
   warm-cool line light sources lie along, and not too far along it. A green wall, a
   wooden table or clutter is not taken for a tinted white.
4. Otherwise grey world restricted to near-neutral pixels, found iteratively, and kept to
   the warm-cool line, at low strength. Artworks are rarely grey on average (browns,
   varnish), so this is the weakest cue.

Gains are per channel, in linear light, and keep luminance: this stage moves hue, never
brightness, and nothing here raises saturation on its own.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from pipeline.card import CHECKER_GREYS, CHECKER_LINEAR, Card, checker_exposure, patch_delta_e
from pipeline.light import Surround, design, robust_fit
from pipeline.srgb import LUMA


def cast_coords(rgb: np.ndarray) -> np.ndarray:
    """(log R/G, log B/G) of linear RGB: 0, 0 is neutral."""
    rgb = np.maximum(np.asarray(rgb, dtype=np.float64), 1e-6)
    return np.log(rgb[..., [0, 2]] / rgb[..., 1:2])


def illuminant_line(a: np.ndarray | float, params: dict[str, Any]) -> np.ndarray | float:
    """log B/G of a light source whose log R/G is `a`: warm lights are steeper than cool."""
    slope = np.where(np.asarray(a) >= 0, params["warmSlope"], params["coolSlope"])
    return slope * a


def project_on_line(coords: np.ndarray, params: dict[str, Any]) -> tuple[np.ndarray, float]:
    """The nearest point on the warm-cool line, and the distance to it.

    Along the line is the light's colour; across it is the surface's own tint.
    """
    best, best_distance = np.zeros(2), np.inf
    for slope in (params["warmSlope"], params["coolSlope"]):
        direction = np.array([1.0, slope]) / np.hypot(1.0, slope)
        t = float(coords @ direction)
        warm_side = t >= 0 if slope == params["warmSlope"] else t <= 0
        point = direction * t if warm_side else np.zeros(2)
        distance = float(np.linalg.norm(coords - point))
        if distance < best_distance:
            best, best_distance = point, distance
    return best, best_distance


def gains_for_cast(cast: np.ndarray) -> np.ndarray:
    """Gains that take a (log R/G, log B/G) cast off."""
    return np.exp(-np.array([cast[0], 0.0, cast[1]]))


def surround_reference(
    surround: Surround | None, params: dict[str, Any]
) -> tuple[np.ndarray | None, dict[str, Any]]:
    """The light's cast as the surround shows it, if the surround is even and its colour
    is near enough the warm-cool line to be a tinted white (or off-white) wall."""
    if surround is None or surround.sides < params["surroundMinSides"] or len(surround.rgb) < 50:
        return None, {"surround": "missing"}
    coords = cast_coords(surround.rgb)
    centre = np.median(coords, axis=0)
    spread = 1.4826 * float(np.median(np.linalg.norm(coords - centre, axis=1)))
    notes = {
        "surroundCast": [round(float(c), 3) for c in centre],
        "surroundSpread": round(spread, 3),
    }
    if spread > params["surroundMaxSpread"]:
        return None, {**notes, "surround": "mixed"}
    # A wall is even; wood grain, tiles and clutter are not (and are often warm-coloured,
    # which would read as warm light).
    _, residual = robust_fit(design(surround.u, surround.v, 2), surround.log_luminance)
    notes["surroundResidual"] = round(residual, 4)
    if residual > params["surroundMaxResidual"]:
        return None, {**notes, "surround": "busy"}
    cast, off_line = project_on_line(centre, params)
    notes["surroundOffLine"] = round(off_line, 3)
    if off_line > params["maxOffLine"] or abs(cast[0]) > params["maxCast"]:
        return None, {**notes, "surround": "coloured"}
    return cast, {**notes, "surround": "used"}


def _neutral_gains(rgb: np.ndarray) -> np.ndarray:
    """Per-channel gains that turn `rgb` grey at the same luminance."""
    rgb = np.maximum(rgb, 1e-6)
    return float(rgb @ LUMA) / rgb


def _blend(gains: np.ndarray, strength: float, limit: tuple[float, float]) -> np.ndarray:
    blended = np.power(np.clip(gains, *limit), strength)
    return blended / float(blended @ LUMA)  # luminance of grey stays put


def paper_reference(work: np.ndarray, params: dict[str, Any]) -> tuple[np.ndarray | None, int]:
    """The median colour of a blank border band, if at least `minSides` sides have one."""
    h, w = work.shape[:2]
    inner, outer = params["paperBand"], params["paperSkip"]
    a, b = max(1, round(outer * h)), max(2, round(inner * h))
    c, d = max(1, round(outer * w)), max(2, round(inner * w))
    bands = [work[a:b, c:-c], work[h - b : h - a, c:-c], work[a:-a, c:d], work[a:-a, w - d : w - c]]
    y = work @ LUMA
    bright = float(np.percentile(y, 98))
    found = []
    for band in bands:
        pixels = band.reshape(-1, 3)
        if len(pixels) < 16:
            continue
        lum = pixels @ LUMA
        median_lum = float(np.median(lum))
        spread = 1.4826 * float(np.median(np.abs(lum - median_lum))) / max(median_lum, 1e-6)
        if (
            median_lum >= params["paperMinBrightness"] * bright
            and spread <= params["paperMaxSpread"]
        ):
            found.append(np.median(pixels, axis=0))
    if len(found) < params["paperMinSides"]:
        return None, len(found)
    return np.median(np.array(found), axis=0), len(found)


def grey_world_gains(work: np.ndarray, params: dict[str, Any]) -> tuple[np.ndarray, float]:
    """Gains from near-neutral pixels, found under the current estimate, a few rounds.

    Returns the gains and the share of pixels the last estimate rested on.
    """
    pixels = work[:: params["greyStride"], :: params["greyStride"]].reshape(-1, 3)
    lum = pixels @ LUMA
    mid = (lum > params["greyMinLuminance"]) & (lum < params["greyMaxLuminance"])
    pixels = pixels[mid]
    if len(pixels) < 100:
        return np.ones(3), 0.0
    gains = _neutral_gains(pixels.mean(axis=0))  # plain grey world to start
    share = 1.0
    for _ in range(params["greyRounds"]):
        corrected = pixels * gains
        chroma = (corrected.max(axis=1) - corrected.min(axis=1)) / np.maximum(
            corrected.max(axis=1), 1e-6
        )
        near = chroma < params["greyMaxChroma"]
        share = float(near.mean())
        if share < params["greyMinShare"]:
            break
        gains = _neutral_gains(pixels[near].mean(axis=0))
    return gains, share


def _keep_grey_luminance(matrix: np.ndarray, grey: np.ndarray) -> np.ndarray:
    """The matrix scaled so the card's grey keeps its luminance: colour, not exposure."""
    after = float(matrix @ grey @ LUMA)
    return matrix * (float(grey @ LUMA) / after) if after > 1e-9 else matrix


def grey_card_matrix(card: Card, params: dict[str, Any]) -> tuple[np.ndarray | None, dict]:
    """Gains that make the printable card's grey patches grey."""
    use = card.usable
    notes: dict[str, Any] = {"patches": int(use.sum())}
    if use.sum() < params["cardMinGreys"]:
        return None, {**notes, "reason": "too few patches"}
    measured = card.measured[use]
    casts = cast_coords(measured)
    # Robustly: one patch off (a fleck of glare, the darkest patch's noise) is left out;
    # greys that disagree as a whole (a printer that mixed them from colours, light that
    # differs across the card) are not a reference.
    middle = np.median(casts, axis=0)
    distance = np.linalg.norm(casts - middle, axis=1)
    spread = 1.4826 * float(np.median(distance))
    inliers = distance <= max(params["cardOutlier"] * spread, params["cardMinReach"])
    weights = np.sqrt(np.maximum(measured[inliers] @ LUMA, 1e-6))
    centre = np.average(casts[inliers], axis=0, weights=weights)
    notes.update(
        cast=[round(float(c), 3) for c in centre],
        spread=round(spread, 3),
        outliers=int((~inliers).sum()),
    )
    if spread > params["cardMaxSpread"] or inliers.sum() < params["cardMinGreys"]:
        return None, {**notes, "reason": "not neutral"}
    gains = np.clip(gains_for_cast(centre), params["minGain"], params["maxGain"])
    gains = np.power(gains, params["cardStrength"])
    return _keep_grey_luminance(np.diag(gains), measured.mean(axis=0)), {**notes, "fit": "gains"}


def checker_matrix(card: Card, params: dict[str, Any]) -> tuple[np.ndarray | None, dict]:
    """A 3×3 matrix (or gains) that brings the ColorChecker's patches to their colours."""
    use = card.usable
    greys = use & np.isin(np.arange(len(use)), CHECKER_GREYS)
    notes: dict[str, Any] = {"patches": int(use.sum())}
    if greys.sum() < params["cardMinGreys"] or use.sum() < params["checkerMinPatches"]:
        return None, {**notes, "reason": "too few patches"}
    measured, reference = card.measured, CHECKER_LINEAR
    # The photo's exposure is not the chart's: compare at the chart's grey luminance.
    exposure = checker_exposure(measured, greys)
    seen = measured * exposure
    grey = measured[greys].mean(axis=0)

    gains = (seen[greys] * reference[greys]).sum(axis=0) / (seen[greys] ** 2).sum(axis=0)
    gains = np.clip(gains, params["minGain"], params["maxGain"])
    by_gains = _keep_grey_luminance(np.diag(gains), grey)
    solved, *_ = np.linalg.lstsq(seen[use], reference[use], rcond=None)
    by_matrix = _keep_grey_luminance(solved.T, grey)

    def error(matrix: np.ndarray) -> float:
        return patch_delta_e(seen[use] @ matrix.T, reference[use])

    before, with_gains, with_matrix = error(np.eye(3)), error(by_gains), error(by_matrix)
    off = by_matrix - np.diag(np.diag(by_matrix))
    sane = (
        np.linalg.det(by_matrix) > 0
        and (np.diag(by_matrix) > 0).all()
        and float(np.abs(off).max()) <= params["checkerMaxOffDiagonal"]
    )
    fit = "matrix" if sane and with_matrix < with_gains - params["checkerMatrixMargin"] else "gains"
    matrix = by_matrix if fit == "matrix" else by_gains
    strength = params["cardStrength"]
    matrix = np.eye(3) + strength * (matrix - np.eye(3))
    after = with_matrix if fit == "matrix" else with_gains
    notes.update(fit=fit, patchDeltaE=[round(before, 2), round(after, 2)])
    return matrix, notes


def card_matrix(card: Card, params: dict[str, Any]) -> tuple[np.ndarray | None, dict]:
    """The colour correction a card gives (rgb @ matrix.T), or None with the reason."""
    found = grey_card_matrix if card.kind == "grey" else checker_matrix
    matrix, notes = found(card, params)
    return matrix, {"kind": card.kind, **card.notes, **notes}


def balance(
    work: np.ndarray,
    params: dict[str, Any],
    calibration_card: bool,
    surround: Surround | None = None,
    card: Card | None = None,
) -> tuple[np.ndarray, dict[str, Any]]:
    """`work`: rectified linear RGB. Returns it balanced, with notes."""
    if not params["enabled"]:
        return work, {"applied": False, "reason": "off"}
    notes: dict[str, Any] = {}
    if card is not None and "cardStrength" in params:  # 1.4.0 on
        matrix, notes["card"] = card_matrix(card, params)
        if matrix is not None:
            out = np.maximum(work @ matrix.T.astype(np.float32), 0.0)
            matrix_notes = [[round(float(v), 4) for v in row] for row in matrix]
            return out, {**notes, "applied": True, "method": "card", "matrix": matrix_notes}
    if card is None and calibration_card:
        notes["calibrationCard"] = "expected, not found"
    limit = (params["minGain"], params["maxGain"])

    paper, sides = paper_reference(work, params)
    notes["paperSides"] = sides
    wall, wall_notes = surround_reference(surround, params) if paper is None else (None, {})
    notes.update(wall_notes)
    if paper is not None:
        gains = _blend(_neutral_gains(paper), params["paperStrength"], limit)
        method = "paper"
    elif wall is not None:
        gains = _blend(gains_for_cast(wall), params["surroundStrength"], limit)
        method = "surround"
    else:
        raw, share = grey_world_gains(work, params)
        notes["neutralShare"] = round(share, 3)
        # Few neutral pixels: the estimate is mostly the work's own colour. Back off.
        strength = params["greyStrength"] * min(1.0, share / params["greyFullShare"])
        if strength <= 0.05:
            return work, {**notes, "applied": False, "reason": "no neutral reference"}
        cast, _ = project_on_line(cast_coords(1 / raw), params)
        cast = cast * min(1.0, params["maxCast"] / max(abs(cast[0]), 1e-9))
        gains = _blend(gains_for_cast(cast), strength, limit)
        method = "greyWorld"
        notes["strength"] = round(strength, 3)
    notes.update(applied=True, method=method, gains=[round(float(g), 4) for g in gains])
    return work * gains.astype(np.float32), notes
