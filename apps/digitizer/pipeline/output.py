"""S7 — output: the digitized work as sRGB JPEG (docs/DIGITIZATION.md §4)."""

from __future__ import annotations

import cv2
import numpy as np

JPEG_QUALITY = 92


def encode_jpeg(image: np.ndarray, quality: int = JPEG_QUALITY) -> bytes:
    """RGB uint8 to baseline JPEG. Nothing from the photo's metadata is carried over."""
    ok, data = cv2.imencode(
        ".jpg", cv2.cvtColor(image, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, quality]
    )
    if not ok:
        raise RuntimeError("JPEG encoding failed")
    return data.tobytes()
