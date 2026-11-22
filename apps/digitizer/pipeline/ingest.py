"""S0 — ingest: bytes to an upright RGB image (docs/DIGITIZATION.md §4)."""

from __future__ import annotations

import cv2
import numpy as np

# Larger photos are refused rather than decoded: a phone camera stays well below this.
MAX_PIXELS = 64_000_000


class FrameInvalidError(ValueError):
    """The bytes are not an image this pipeline takes."""


def decode(data: bytes) -> np.ndarray:
    """JPEG/PNG/WebP bytes to RGB uint8, turned upright by the EXIF orientation.

    Corner hints are in the upright image's pixels, as the phone shows it.
    """
    buffer = np.frombuffer(data, dtype=np.uint8)
    # IMREAD_COLOR applies the EXIF orientation.
    image = cv2.imdecode(buffer, cv2.IMREAD_COLOR) if buffer.size else None
    if image is None:
        raise FrameInvalidError("not a decodable image")
    h, w = image.shape[:2]
    if h * w > MAX_PIXELS:
        raise FrameInvalidError(f"image is {w}×{h}, over {MAX_PIXELS} pixels")
    return cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
