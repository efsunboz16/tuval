"""Small synthetic scenes for stage tests: a known work on a wall, at a known quad."""

from __future__ import annotations

import cv2
import numpy as np

from pipeline.srgb import to_linear, to_srgb

QUAD = np.array([[180.0, 120.0], [610.0, 150.0], [590.0, 470.0], [160.0, 440.0]])
PHOTO_SIZE = (800, 600)


def scene(
    work: np.ndarray,
    quad: np.ndarray = QUAD,
    size: tuple[int, int] = PHOTO_SIZE,
    wall: tuple[int, int, int] = (225, 223, 218),
    gradient: tuple[float, float] = (0.0, 0.0),
    cast: tuple[float, float, float] = (1.0, 1.0, 1.0),
    noise: float = 0.0,
    seed: int = 0,
    beside: tuple[np.ndarray, np.ndarray] | None = None,
) -> np.ndarray:
    """`work` (sRGB uint8) warped onto a plain wall, lit by a linear gradient and a cast.

    `beside`: another flat thing on the wall (a calibration card) and its quad."""
    w, h = size
    wh, ww = work.shape[:2]
    src = np.array([[0, 0], [ww, 0], [ww, wh], [0, wh]], np.float32)
    matrix = cv2.getPerspectiveTransform(src, quad.astype(np.float32))
    warped = cv2.warpPerspective(to_linear(work), matrix, size, flags=cv2.INTER_LINEAR)
    mask = cv2.warpPerspective(np.ones((wh, ww), np.float32), matrix, size)[..., None]
    back = np.broadcast_to(to_linear(np.array([[wall]], np.uint8))[0, 0], (h, w, 3))
    linear = warped * mask + back * (1 - mask)
    if beside is not None:
        thing, at = beside
        th, tw = thing.shape[:2]
        corners = np.array([[0, 0], [tw, 0], [tw, th], [0, th]], np.float32)
        to = cv2.getPerspectiveTransform(corners, np.asarray(at, np.float32))
        drawn = cv2.warpPerspective(to_linear(thing), to, size, flags=cv2.INTER_LINEAR)
        on = cv2.warpPerspective(np.ones((th, tw), np.float32), to, size)[..., None]
        linear = drawn * on + linear * (1 - on)
    x = np.linspace(-0.5, 0.5, w, dtype=np.float32)[None, :]
    y = np.linspace(-0.5, 0.5, h, dtype=np.float32)[:, None]
    linear = linear * (1 + gradient[0] * x + gradient[1] * y)[..., None]
    linear = linear * np.array(cast, np.float32)
    out = to_srgb(linear).astype(np.float32)
    if noise:
        out += np.random.default_rng(seed).normal(0, noise, out.shape)
    return np.clip(np.round(out), 0, 255).astype(np.uint8)


def flat_work(colour: tuple[int, int, int], size: tuple[int, int] = (300, 220)) -> np.ndarray:
    return np.full((size[1], size[0], 3), colour, np.uint8)
