"""S7 — output: the work as sRGB JPEG with an embedded profile (docs/DIGITIZATION.md §4)."""

from __future__ import annotations

import io
from functools import cache

import numpy as np
from PIL import Image, ImageCms

JPEG_QUALITY = 92


@cache
def srgb_profile() -> bytes:
    """An sRGB ICC profile (littleCMS's built-in), so viewers need not guess the colours."""
    return ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()


def encode_jpeg(image: np.ndarray, quality: int = JPEG_QUALITY) -> bytes:
    """RGB uint8 to JPEG: no chroma subsampling (fine colour edges in art), sRGB profile,
    and nothing from the photo's metadata."""
    buffer = io.BytesIO()
    Image.fromarray(image, "RGB").save(
        buffer, "JPEG", quality=quality, subsampling=0, optimize=True, icc_profile=srgb_profile()
    )
    return buffer.getvalue()
