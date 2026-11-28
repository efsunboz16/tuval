"""S5 — glare from a burst (docs/DIGITIZATION.md §4, ROADMAP 9.6b).

A reflection moves when the phone moves; the work does not. The burst's other frames are
aligned to the rectified first frame (SIFT features, the glare masked out of both, and a
homography), their exposure matched to it on what is not glare, and where
the first frame is clearly brighter than the darkest aligned frame (a highlight adds
light, it never takes it away) that frame's pixels take its place, through a feathered
mask, so no seam shows where it starts.

A frame that cannot be aligned is left out, and the reason recorded; without any, the
first frame goes on alone, as with a single photo.
"""

from __future__ import annotations

from typing import Any

import cv2
import numpy as np

from pipeline.srgb import luminance, to_linear, to_srgb


def _scaled(image: np.ndarray, long_edge: int) -> tuple[np.ndarray, float]:
    h, w = image.shape[:2]
    scale = min(1.0, long_edge / max(h, w))
    if scale == 1.0:
        return image, 1.0
    size = (round(w * scale), round(h * scale))
    return cv2.resize(image, size, interpolation=cv2.INTER_AREA), scale


def _bright_mask(image: np.ndarray, level: int, grow: int) -> np.ndarray:
    """Blown and near-blown highlights, grown by `grow` pixels: no place to match on."""
    bright = (image.min(axis=2) >= level).astype(np.uint8)
    if grow > 0:
        bright = cv2.dilate(bright, np.ones((2 * grow + 1, 2 * grow + 1), np.uint8))
    return bright.astype(bool)


def _scale_matrix(scale: float) -> np.ndarray:
    return np.array([[scale, 0, 0], [0, scale, 0], [0, 0, 1]], dtype=np.float64)


def align(
    work: np.ndarray, frame: np.ndarray, params: dict[str, Any]
) -> tuple[np.ndarray | None, dict[str, Any]]:
    """The homography from the rectified first frame's pixels to `frame`'s, or None with
    the reason. Features find the work wherever the phone moved it."""
    long_edge = params["alignLongEdge"]
    small_work, work_scale = _scaled(work, long_edge)
    small_frame, frame_scale = _scaled(frame, round(long_edge * params["frameScale"]))
    grow = max(1, round(params["glareGrow"] * max(small_work.shape[:2])))
    work_glare = _bright_mask(small_work, params["glareLevel"], grow)
    frame_glare = _bright_mask(small_frame, params["glareLevel"], grow)
    grey_work = cv2.cvtColor(small_work, cv2.COLOR_RGB2GRAY)
    grey_frame = cv2.cvtColor(small_frame, cv2.COLOR_RGB2GRAY)

    # SIFT: AKAZE left OpenCV 5's main package, and SIFT's patent has run out.
    sift = cv2.SIFT_create(nfeatures=params["features"])
    kp_w, des_w = sift.detectAndCompute(grey_work, (~work_glare).astype(np.uint8) * 255)
    kp_f, des_f = sift.detectAndCompute(grey_frame, (~frame_glare).astype(np.uint8) * 255)
    if des_w is None or des_f is None or len(kp_w) < 4 or len(kp_f) < 4:
        return None, {"reason": "features"}
    pairs = cv2.BFMatcher(cv2.NORM_L2).knnMatch(des_w, des_f, k=2)
    ratio = params["ratio"]
    good = [p[0] for p in pairs if len(p) == 2 and p[0].distance < ratio * p[1].distance]
    if len(good) < params["minInliers"]:
        return None, {"reason": "features", "matches": len(good)}
    src = np.float32([kp_w[m.queryIdx].pt for m in good])
    dst = np.float32([kp_f[m.trainIdx].pt for m in good])
    found, inliers = cv2.findHomography(src, dst, cv2.RANSAC, params["ransacReproj"])
    count = int(inliers.sum()) if inliers is not None else 0
    if found is None or count < params["minInliers"]:
        return None, {"reason": "features", "inliers": count}

    # No ECC on top, as DIGITIZATION.md §4 first planned: measured against the burst set's
    # true corners the features land within 0.2 px on average, and ECC, pulled by the
    # glare's faint tail that no mask catches, moved some frames tens of pixels off.
    # Small work pixels → small frame pixels; to full sizes on both sides.
    full = np.linalg.inv(_scale_matrix(frame_scale)) @ found @ _scale_matrix(work_scale)
    return full / full[2, 2], {"inliers": count}


def remove_glare(
    work: np.ndarray, others: list[np.ndarray], params: dict[str, Any]
) -> tuple[np.ndarray, dict[str, Any]]:
    """The rectified first frame (sRGB uint8) with its glare taken from the other frames
    (full photos, upright RGB uint8), and what was done."""
    h, w = work.shape[:2]
    record: dict[str, Any] = {"frames": 1 + len(others), "used": 0, "dropped": []}
    base = to_linear(work).astype(np.float32)
    glare_0 = _bright_mask(work, params["glareLevel"], 0)
    aligned: list[np.ndarray] = []
    for index, frame in enumerate(others, start=1):
        homography, info = align(work, frame, params)
        if homography is None:
            record["dropped"].append({"frame": index, **info})
            continue
        warped = cv2.warpPerspective(
            frame, homography, (w, h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
            borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0),
        )  # fmt: skip
        inside = cv2.warpPerspective(
            np.ones(frame.shape[:2], np.uint8), homography, (w, h),
            flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP,
        ).astype(bool)  # fmt: skip
        # Exposure: per channel, on what neither frame shows as glare.
        match = inside & ~glare_0 & ~_bright_mask(warped, params["glareLevel"], 0)
        if match.mean() < params["minOverlap"]:
            record["dropped"].append({"frame": index, "reason": "overlap", **info})
            continue
        linear = to_linear(warped).astype(np.float32)
        theirs = np.maximum(np.median(linear[match], axis=0), 1e-4)
        linear *= (np.median(base[match], axis=0) / theirs).astype(np.float32)
        # Misaligned frames differ everywhere, not only at the glare: a median gap in the
        # first frame's sRGB levels.
        gap = to_srgb(linear[match]).astype(np.float32) - work[match].astype(np.float32)
        residual = round(float(np.median(np.abs(gap))), 2)
        if residual > params["maxResidual"]:
            dropped = {"frame": index, "reason": "residual", "residual": residual}
            record["dropped"].append(dropped | info)
            continue
        linear[~inside] = np.inf  # never the darkest where the frame has no pixels
        aligned.append(linear)
        record.setdefault("aligned", []).append({"frame": index, "residual": residual} | info)
    record["used"] = 1 + len(aligned)
    if not aligned:
        return work, record

    # Per pixel, the darkest aligned frame: a highlight only ever adds light.
    stack = np.stack(aligned)
    lum = np.stack([luminance(np.where(np.isfinite(f), f, 0)) for f in aligned])
    lum[~np.isfinite(stack[..., 0])] = np.inf
    darkest = np.argmin(lum, axis=0)
    fill = np.take_along_axis(stack, darkest[None, ..., None], axis=0)[0]
    fill_lum = np.take_along_axis(lum, darkest[None], axis=0)[0]
    has_fill = np.isfinite(fill_lum)
    fill = np.where(has_fill[..., None], fill, base)

    # Where the first frame is clearly brighter than anything near the same place in the
    # darkest frame. "Near": frames aligned to a pixel or two still differ at every edge;
    # a highlight is brighter than its whole neighbourhood.
    base_lum = luminance(base)
    slack = max(1, round(params["alignSlack"] * max(h, w)))
    near = cv2.dilate(
        np.where(has_fill, fill_lum, 0).astype(np.float32),
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * slack + 1, 2 * slack + 1)),
    )
    gap = base_lum - np.where(has_fill, near, base_lum)
    found = (gap >= params["excessAbs"]) & (gap >= params["excessFrom"] * base_lum)
    # The work's outermost pixels hold a little of the wall, sampled differently in every
    # frame: not glare.
    band = max(2, round(params["edgeBand"] * max(h, w)))
    found[:band], found[-band:], found[:, :band], found[:, -band:] = False, False, False, False
    # Specks of noise are not glare.
    speck = max(1, round(params["speck"] * max(h, w)))
    core = cv2.morphologyEx(
        found.astype(np.uint8), cv2.MORPH_OPEN, np.ones((speck, speck), np.uint8)
    )
    # The whole highlight is taken from the darkest frame: its middle too, where every
    # frame may be blown and no gap shows (that frame's own glare, if any, is a smooth
    # part of its picture, not a hole with an edge), and the faint tail round it.
    contours, _ = cv2.findContours(core, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    region = np.zeros_like(core)
    cv2.drawContours(region, contours, -1, 1, thickness=cv2.FILLED)
    reach = max(1, round(params["haloGrow"] * max(h, w)))
    region = cv2.dilate(
        region, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * reach + 1, 2 * reach + 1))
    )
    weight = cv2.GaussianBlur(
        region.astype(np.float32), (0, 0), max(1.0, params["feather"] * max(h, w))
    )
    weight = np.where(has_fill, np.clip(weight, 0, 1), 0).astype(np.float32)

    # A feathered mix, not a Laplacian pyramid: the fill is matched to the first frame's
    # exposure already, and a pyramid carried the highlight's own steep edge into its
    # coarse bands, leaving a dark ring round it.
    merged = base * (1 - weight[..., None]) + fill.astype(np.float32) * weight[..., None]
    out = to_srgb(np.clip(merged, 0, 1))
    record["replacedPct"] = round(float((weight > 0.5).mean() * 100), 3)
    return out, record
