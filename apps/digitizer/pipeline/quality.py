"""S8 — quality score, 0..100, with concrete issues (docs/DIGITIZATION.md §4).

The person sees "good" or "consider retaking" and a tip, not the number. Issue codes are
stable; the app turns them into its own words (mobile tr.json, ROADMAP 9.4).
"""

from __future__ import annotations

from typing import Any

import cv2
import numpy as np

# A blown highlight: every channel at the top of the range.
GLARE_LEVEL = 250


def glare_blobs(image: np.ndarray, min_blob: float) -> tuple[float, list[float] | None]:
    """(share of the image blown out, in percent; bounding box [x0, y0, x1, y1] of the
    largest blob, as fractions of the image) — blobs under `min_blob` are texture."""
    clipped = (image.min(axis=2) >= GLARE_LEVEL).astype(np.uint8)
    if not clipped.any():
        return 0.0, None
    count, _, stats, _ = cv2.connectedComponentsWithStats(clipped, connectivity=8)
    areas = stats[1:count, cv2.CC_STAT_AREA]
    big = np.flatnonzero(areas >= min_blob * clipped.size)
    if len(big) == 0:
        return 0.0, None
    share = float(areas[big].sum() / clipped.size * 100)
    x, y, w, h = stats[1 + big[np.argmax(areas[big])], :4]
    H, W = clipped.shape  # noqa: N806
    return share, [round(x / W, 3), round(y / H, 3), round((x + w) / W, 3), round((y + h) / H, 3)]


def sharpness(image: np.ndarray, long_edge: int) -> float:
    """Variance of the Laplacian at a fixed scale: higher is sharper."""
    h, w = image.shape[:2]
    scale = min(1.0, long_edge / max(h, w))
    grey = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
    if scale < 1:
        grey = cv2.resize(grey, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    return float(cv2.Laplacian(grey, cv2.CV_32F).var())


def assess(
    work_before: np.ndarray,
    result: np.ndarray,
    corner_confidence: float,
    params: dict[str, Any],
) -> dict[str, Any]:
    """`work_before`: the rectified work before any enhancement (exposure is judged there);
    `result`: the final sRGB image."""
    issues: list[dict[str, Any]] = []
    penalty = 0.0
    tips = params["tips"]

    def issue(code: str, weight: float, region: list[float] | None = None) -> None:
        nonlocal penalty
        penalty += weight
        issues.append({"code": code, "region": region, "tip": tips[code]})

    glare, region = glare_blobs(work_before, params["glareMinBlob"])
    if glare >= params["glareWarnPct"]:
        issue("GLARE", min(params["glareMaxPenalty"], params["glarePenaltyPerPct"] * glare), region)

    sharp = sharpness(result, params["sharpnessLongEdge"])
    if sharp < params["blurBelow"]:
        issue("BLUR", params["blurPenalty"] * (1 - sharp / params["blurBelow"]))

    grey = cv2.cvtColor(work_before, cv2.COLOR_RGB2GRAY)
    dark = float((grey <= 3).mean() * 100)
    bright = float((grey >= 252).mean() * 100)
    if dark >= params["clipWarnPct"]:
        issue("UNDEREXPOSED", params["clipPenalty"])
    if bright - glare >= params["clipWarnPct"]:
        issue("OVEREXPOSED", params["clipPenalty"])

    if corner_confidence < params["cornersUncertainBelow"]:
        issue("CORNERS_UNCERTAIN", params["cornersPenalty"] * (1 - corner_confidence))

    if max(result.shape[:2]) < params["lowResolutionBelow"]:
        issue("LOW_RESOLUTION", params["lowResolutionPenalty"])

    score = round(max(0.0, 100.0 - penalty))
    good = score >= params["retakeBelow"]
    # Corners in doubt (1.6.0, ROADMAP 12.3a): the work may be cut, or not the work at all;
    # that is never "looks good", whatever the rest scores.
    uncertain = any(i["code"] == "CORNERS_UNCERTAIN" for i in issues)
    if uncertain and params.get("uncertainCornersRetake", False):
        good = False
    return {
        "score": score,
        "verdict": "good" if good else "retake",
        "issues": issues,
        "measures": {
            "glarePct": round(glare, 3),
            "sharpness": round(sharp, 1),
            "darkClipPct": round(dark, 3),
            "brightClipPct": round(bright, 3),
            "cornerConfidence": round(corner_confidence, 3),
        },
    }
