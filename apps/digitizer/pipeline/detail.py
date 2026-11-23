"""S6 — noise and sharpness (docs/DIGITIZATION.md §4).

Texture is content: brush marks and paper fibre stay. Denoising is light and only when
the photo is noisy; sharpening is a small-radius unsharp mask whose result is held within
each pixel's neighbourhood range, so edges get no bright or dark halo.
"""

from __future__ import annotations

from typing import Any

import cv2
import numpy as np


def noise_sigma(grey: np.ndarray) -> float:
    """Immerkær's fast noise estimate (1996), in the image's own units."""
    kernel = np.array([[1, -2, 1], [-2, 4, -2], [1, -2, 1]], np.float32)
    response = cv2.filter2D(grey.astype(np.float32), -1, kernel)[1:-1, 1:-1]
    h, w = grey.shape
    return float(np.sqrt(np.pi / 2) * np.abs(response).sum() / (6 * (w - 2) * (h - 2)))


def enhance_detail(srgb: np.ndarray, params: dict[str, Any]) -> tuple[np.ndarray, dict[str, Any]]:
    """`srgb`: the work as sRGB uint8 (noise is judged where it is seen)."""
    if not params["enabled"]:
        return srgb, {"applied": False, "reason": "off"}
    grey = cv2.cvtColor(srgb, cv2.COLOR_RGB2GRAY)
    sigma = noise_sigma(grey)
    notes: dict[str, Any] = {"noiseSigma": round(sigma, 2)}
    out = srgb
    if sigma >= params["denoiseFromSigma"]:
        colour = min(params["denoiseMaxColour"], params["denoiseColourPerSigma"] * sigma)
        out = cv2.bilateralFilter(out, params["denoiseDiameter"], colour, params["denoiseSpace"])
        notes["denoise"] = {"bilateralColour": round(colour, 1)}

    amount = params["sharpenAmount"]
    if amount > 0:
        image = out.astype(np.float32)
        blurred = cv2.GaussianBlur(image, (0, 0), params["sharpenRadius"])
        sharpened = image + amount * (image - blurred)
        kernel = np.ones((3, 3), np.uint8)
        low = cv2.erode(out, kernel).astype(np.float32)
        high = cv2.dilate(out, kernel).astype(np.float32)
        out = np.clip(np.clip(sharpened, low, high), 0, 255).astype(np.uint8)
        notes["sharpen"] = {"radius": params["sharpenRadius"], "amount": amount}
    notes["applied"] = True
    return out, notes
