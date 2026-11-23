"""sRGB transfer functions. Colour work happens in linear light (docs/DIGITIZATION.md §4 S0).

Both directions go through lookup tables: a 4096 px work is 50 M samples, and the exact
formulas would hold several full-size float copies at once.
"""

from __future__ import annotations

import numpy as np

# Rec. 709 / sRGB luminance weights, for linear RGB.
LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
# Linear → sRGB table resolution; fine enough that the darkest steps stay under 1/255.
ENCODE_STEPS = 65536


def _decode(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _encode(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


_TO_LINEAR = _decode(np.arange(256) / 255.0).astype(np.float32)
_TO_SRGB = np.round(_encode(np.linspace(0, 1, ENCODE_STEPS)) * 255).astype(np.uint8)


def to_linear(srgb: np.ndarray) -> np.ndarray:
    """sRGB uint8 to linear float32 in [0, 1]."""
    return _TO_LINEAR[srgb]


def to_srgb(linear: np.ndarray) -> np.ndarray:
    """Linear float to sRGB uint8, clipped."""
    index = np.clip(linear, 0.0, 1.0) * (ENCODE_STEPS - 1) + 0.5
    return _TO_SRGB[index.astype(np.int32)]


def luminance(linear: np.ndarray) -> np.ndarray:
    return linear @ LUMA
