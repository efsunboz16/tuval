"""Synthetic dataset: public-domain works photographed by a simulated phone.

Without a scanner there are no true references for real photos yet, so the first set is
made: each work (seed/assets, museum images) is placed on a wall or table, seen by a
pinhole camera at an angle, lit unevenly, given a colour cast, noise, blur, sometimes a
glare spot, and saved as JPEG. The truth (corners, colours) is known exactly, so every
run is comparable. Real photos keep the same format (eval/dataset.py) and are reported
apart: a simulation does not have a real phone's HDR or sharpening.

    uv run python -m eval.synth                       # → eval/data/synthetic-v1
    uv run python -m eval.synth --variant v2          # → eval/data/synthetic-v2

    uv run python -m eval.synth --variant burst       # → eval/data/synthetic-burst
    uv run python -m eval.synth --variant card        # → eval/data/synthetic-card

v1 follows the pipeline's own assumptions (smooth light, near-white walls, one cast).
v2 breaks them on purpose, so a stage tuned on v1 shows whether it does harm elsewhere:
coloured walls, tiled or striped tables, a passepartout, a spotlight, a green fluorescent
cast and mixed light (warm on one side, cool on the other).
burst (ROADMAP 9.6b) is three frames of a glossy work with glare, the phone moved a little
sideways between them and turned back to the work. The scene is drawn once on the work's
plane, so its light is the same in every frame; only the glare moves, as a reflection
does: the point on the plane mirroring the lamp moves the way the camera moved, by a
share of it (the lamp's distance over the lamp's and the camera's).
card (ROADMAP 9.6c) is v1 with a calibration card on the wall or table beside the work:
the printable grey card as a home printer makes it (slightly blue paper, each grey
slightly tinted) or a pocket ColorChecker; half the samples' camera also mixes its
channels a little, which gains cannot undo and a ColorChecker's matrix can.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from eval.dataset import DATA_DIR, Label, save_label, write_rgb

REPO_ROOT = Path(__file__).resolve().parents[3]
SEED_ASSETS = REPO_ROOT / "seed" / "assets"
SYNTH_VERSION = "synthetic-v1"
VARIANTS = ("v1", "v2", "burst", "card")

REFERENCE_LONG_EDGE = 1600
PHOTO_LONG, PHOTO_SHORT = 2000, 1500
# Corners stay this far inside the frame (share of the short side).
FRAME_MARGIN = 0.03

# Channel gains (linear RGB, green = 1) for the light sources the set imitates.
CASTS: dict[str, tuple[float, float, float]] = {
    "daylight": (1.0, 1.0, 1.0),
    "lamp": (1.25, 1.0, 0.62),  # warm tungsten-like
    "shade": (0.86, 1.0, 1.18),  # blue window shade
}
# v2 only: lights the pipeline's warm-cool line does not describe.
FLUORESCENT = (0.9, 1.0, 0.86)  # greenish tube
# v2 walls, sRGB: coloured paint, not tinted white.
WALL_COLOURS = [(176, 196, 168), (196, 120, 96), (64, 84, 120), (220, 200, 150), (150, 150, 158)]
MAT_COLOURS = [(244, 242, 236), (236, 228, 210), (40, 40, 42)]


# --- colour ---------------------------------------------------------------------------


def srgb_to_linear(image: np.ndarray) -> np.ndarray:
    x = image.astype(np.float32) / 255.0
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(linear: np.ndarray) -> np.ndarray:
    x = np.clip(linear, 0.0, 1.0)
    y = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    return np.clip(np.round(y * 255.0), 0, 255).astype(np.uint8)


# --- conditions -----------------------------------------------------------------------


@dataclass(frozen=True)
class Conditions:
    background: str  # wall | table
    pitch: float  # degrees, camera tilt around the horizontal axis
    yaw: float
    roll: float
    coverage: float  # long side of the work's bounding box / long side of the photo
    light_gradient: tuple[float, float]  # relative change across x and y
    vignette: float
    cast: str
    cast_strength: float  # 0 = neutral, 1 = full cast
    exposure: float
    noise_sigma: float  # sRGB levels
    blur_sigma: float  # pixels
    glare: bool
    jpeg_quality: int
    # v2 (None / False in v1):
    wall_rgb: tuple[int, int, int] | None = None
    pattern: str | None = None  # tiles | cloth, replaces the table
    mat: tuple[float, tuple[int, int, int]] | None = None  # width share, sRGB colour
    spotlight: tuple[float, float, float, float] | None = None  # x, y, radius, gain
    special_cast: str | None = None  # fluorescent | mixed
    # Training scenes only (train/make_data.py, ROADMAP 9.7): a picture frame round the
    # work (and its mat), width share of the work's long side and style. The evaluation
    # sets never draw one, so they render as before.
    frame: tuple[float, str] | None = None

    def to_json(self) -> dict[str, Any]:
        extra: dict[str, Any] = {}
        if self.wall_rgb is not None:
            extra["wallRgb"] = list(self.wall_rgb)
        if self.pattern is not None:
            extra["pattern"] = self.pattern
        if self.mat is not None:
            extra["mat"] = {"share": round(self.mat[0], 3), "rgb": list(self.mat[1])}
        if self.spotlight is not None:
            extra["spotlight"] = [round(v, 3) for v in self.spotlight]
        if self.special_cast is not None:
            extra["specialCast"] = self.special_cast
        if self.frame is not None:
            extra["frame"] = {"share": round(self.frame[0], 3), "style": self.frame[1]}
        return extra | {
            "background": self.background,
            "pitch": round(self.pitch, 2),
            "yaw": round(self.yaw, 2),
            "roll": round(self.roll, 2),
            "coverage": round(self.coverage, 3),
            "lightGradient": [round(v, 3) for v in self.light_gradient],
            "vignette": round(self.vignette, 3),
            "cast": self.cast,
            "castStrength": round(self.cast_strength, 3),
            "exposure": round(self.exposure, 3),
            "noiseSigma": round(self.noise_sigma, 2),
            "blurSigma": round(self.blur_sigma, 2),
            "glare": self.glare,
            "jpegQuality": self.jpeg_quality,
        }  # fmt: skip


def draw_conditions(rng: np.random.Generator, surface: str) -> Conditions:
    cast = str(rng.choice(list(CASTS), p=[0.45, 0.35, 0.2]))
    return Conditions(
        background=str(rng.choice(["wall", "table"])),
        pitch=float(rng.uniform(-18, 18)),
        yaw=float(rng.uniform(-18, 18)),
        roll=float(rng.uniform(-6, 6)),
        coverage=float(rng.uniform(0.55, 0.88)),
        light_gradient=(float(rng.uniform(-0.45, 0.45)), float(rng.uniform(-0.45, 0.45))),
        vignette=float(rng.uniform(0.0, 0.35)),
        cast=cast,
        cast_strength=0.0 if cast == "daylight" else float(rng.uniform(0.4, 1.0)),
        exposure=float(rng.uniform(0.75, 1.1)),
        noise_sigma=float(rng.uniform(0.5, 3.5)),
        blur_sigma=float(rng.choice([0.0, 0.0, rng.uniform(0.4, 1.4)])),
        glare=surface == "glass",
        jpeg_quality=int(rng.integers(86, 95)),
    )


def draw_v2(rng: np.random.Generator, cond: Conditions) -> Conditions:
    """v2's extra conditions, from their own random stream (v1 draws stay as they were)."""
    wall_rgb = pattern = mat = spotlight = special = None
    if cond.background == "wall":
        if rng.random() < 0.7:
            wall_rgb = tuple(int(v) for v in WALL_COLOURS[rng.integers(len(WALL_COLOURS))])
    else:
        pattern = str(rng.choice(["tiles", "cloth"]))
    if rng.random() < 0.35:
        mat = (float(rng.uniform(0.06, 0.15)), MAT_COLOURS[rng.integers(len(MAT_COLOURS))])
    if rng.random() < 0.6:
        spotlight = (
            float(rng.uniform(0.2, 0.8)),
            float(rng.uniform(0.2, 0.8)),
            float(rng.uniform(0.12, 0.3)),
            float(rng.uniform(0.6, 1.5)),
        )
    roll = rng.random()
    if roll < 0.2:
        special = "fluorescent"
    elif roll < 0.4:
        special = "mixed"
    return replace(
        cond, wall_rgb=wall_rgb, pattern=pattern, mat=mat, spotlight=spotlight,
        special_cast=special,
    )  # fmt: skip


# --- geometry -------------------------------------------------------------------------


def rotation(pitch: float, yaw: float, roll: float) -> np.ndarray:
    p, y, r = (math.radians(v) for v in (pitch, yaw, roll))
    rx = np.array([[1, 0, 0], [0, math.cos(p), -math.sin(p)], [0, math.sin(p), math.cos(p)]])
    ry = np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]])
    rz = np.array([[math.cos(r), -math.sin(r), 0], [math.sin(r), math.cos(r), 0], [0, 0, 1]])
    return rz @ ry @ rx


def plane_homography(
    ref_size: tuple[int, int],
    physical: tuple[float, float],
    photo_size: tuple[int, int],
    cond: Conditions,
    offset: tuple[float, float],
    distance: float,
) -> np.ndarray:
    """Reference pixels → photo pixels for the work on a plane seen by a pinhole camera."""
    ref_w, ref_h = ref_size
    h_cm, w_cm = physical
    photo_w, photo_h = photo_size
    focal = 0.9 * max(photo_w, photo_h)  # about a 26 mm-equivalent phone lens
    k = np.array([[focal, 0, photo_w / 2], [0, focal, photo_h / 2], [0, 0, 1]])
    r = rotation(cond.pitch, cond.yaw, cond.roll)
    t = np.array([offset[0], offset[1], distance])
    # (u, v) on the reference → (X, Y) in cm on the work's plane, centred.
    s = np.array([[w_cm / ref_w, 0, -w_cm / 2], [0, h_cm / ref_h, -h_cm / 2], [0, 0, 1]])
    plane = np.column_stack([r[:, 0], r[:, 1], t])
    homography = k @ plane @ s
    return homography / homography[2, 2]


def project(homography: np.ndarray, points: np.ndarray) -> np.ndarray:
    pts = np.column_stack([points, np.ones(len(points))]) @ homography.T
    return pts[:, :2] / pts[:, 2:3]


def place_work(
    rng: np.random.Generator,
    ref_size: tuple[int, int],
    physical: tuple[float, float],
    photo_size: tuple[int, int],
    cond: Conditions,
) -> tuple[np.ndarray, np.ndarray, float]:
    """A homography whose quad covers `coverage` of the frame and stays inside it.

    Wide works at a steep angle may not fit: the coverage then shrinks until they do, and
    the coverage used is returned so the label tells the truth.
    """
    homography, quad, coverage, _, _ = _place(rng, ref_size, physical, photo_size, cond)
    return homography, quad, coverage


def _place(
    rng: np.random.Generator,
    ref_size: tuple[int, int],
    physical: tuple[float, float],
    photo_size: tuple[int, int],
    cond: Conditions,
) -> tuple[np.ndarray, np.ndarray, float, tuple[float, float], float]:
    """`place_work`, with the camera's offset and distance it settled on."""
    ref_w, ref_h = ref_size
    photo_w, photo_h = photo_size
    ref_corners = np.array([[0, 0], [ref_w, 0], [ref_w, ref_h], [0, ref_h]], dtype=np.float64)
    margin = FRAME_MARGIN * min(photo_w, photo_h)
    coverage = cond.coverage
    for attempt in range(400):
        if attempt and attempt % 20 == 0:
            coverage *= 0.95
        offset = (
            float(rng.uniform(-0.08, 0.08)) * physical[1],
            float(rng.uniform(-0.08, 0.08)) * physical[0],
        )
        # Coverage falls as the camera moves back: bisect the distance.
        near, far = 1.0, 100.0 * max(physical)
        for _ in range(50):
            distance = (near + far) / 2
            quad = project(
                plane_homography(ref_size, physical, photo_size, cond, offset, distance),
                ref_corners,
            )
            span = max(np.ptp(quad[:, 0]), np.ptp(quad[:, 1])) / max(photo_w, photo_h)
            if span > coverage:
                near = distance
            else:
                far = distance
        homography = plane_homography(ref_size, physical, photo_size, cond, offset, distance)
        quad = project(homography, ref_corners)
        inside = (
            quad[:, 0].min() >= margin
            and quad[:, 1].min() >= margin
            and quad[:, 0].max() <= photo_w - margin
            and quad[:, 1].max() <= photo_h - margin
        )
        if inside:
            return homography, quad, coverage, offset, distance
    raise RuntimeError("could not place the work inside the frame")


# --- rendering ------------------------------------------------------------------------


def background(rng: np.random.Generator, kind: str, size: tuple[int, int]) -> np.ndarray:
    """A plain wall or a wooden table, in linear RGB."""
    w, h = size
    low = cv2.resize(rng.normal(0, 1, (12, 16)).astype(np.float32), (w, h), cv2.INTER_CUBIC)
    grain = rng.normal(0, 1, (h, w)).astype(np.float32)
    if kind == "wall":
        base = np.array(
            [rng.uniform(205, 235), rng.uniform(203, 232), rng.uniform(195, 228)], np.float32
        )
        tone = 1 + 0.03 * low + 0.01 * grain
    else:
        base = np.array(
            [rng.uniform(120, 170), rng.uniform(80, 115), rng.uniform(45, 75)], np.float32
        )
        y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
        freq = rng.uniform(18, 40)
        stripes = np.sin(2 * np.pi * (freq * y + 0.6 * low))
        tone = 1 + 0.12 * stripes + 0.04 * low + 0.02 * grain
    srgb = np.clip(base[None, None, :] * tone[..., None], 0, 255).astype(np.uint8)
    return srgb_to_linear(srgb)


def light_field(cond: Conditions, size: tuple[int, int]) -> np.ndarray:
    w, h = size
    x = np.linspace(-0.5, 0.5, w, dtype=np.float32)[None, :]
    y = np.linspace(-0.5, 0.5, h, dtype=np.float32)[:, None]
    gx, gy = cond.light_gradient
    gradient = 1 + gx * x + gy * y
    r2 = (x**2 + y**2) / 0.5
    field = cond.exposure * gradient * (1 - cond.vignette * r2)
    if cond.spotlight is not None:
        sx, sy, radius, gain = cond.spotlight
        d2 = ((x + 0.5 - sx) * w / max(w, h)) ** 2 + ((y + 0.5 - sy) * h / max(w, h)) ** 2
        field = field * (1 + gain * np.exp(-d2 / (2 * radius**2))) / (1 + gain / 2)
    return np.clip(field, 0.05, None)


def pattern_background(rng: np.random.Generator, kind: str, size: tuple[int, int]) -> np.ndarray:
    """v2 tables: ceramic tiles with grout, or a striped cloth, in linear RGB."""
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    if kind == "tiles":
        step = rng.uniform(90, 180)
        a = np.array(rng.integers(150, 235, 3), np.float32)
        b = np.array(rng.integers(60, 200, 3), np.float32)
        checker = ((xx // step + yy // step) % 2)[..., None]
        srgb = a * checker + b * (1 - checker)
        grout = ((xx % step) < 4) | ((yy % step) < 4)
        srgb[grout] = (210, 205, 195)
    else:
        colours = rng.integers(30, 230, (4, 3)).astype(np.float32)
        band = ((xx + 0.3 * yy) // rng.uniform(25, 60) % 4).astype(int)
        srgb = colours[band]
    srgb = np.clip(srgb + rng.normal(0, 3, srgb.shape), 0, 255).astype(np.uint8)
    return srgb_to_linear(srgb)


def glare_spot(rng: np.random.Generator, quad: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """An elliptical specular highlight somewhere on the work (additive, linear)."""
    w, h = size
    centre = quad.mean(axis=0) + rng.uniform(-0.25, 0.25, 2) * np.ptp(quad, axis=0)
    radius = rng.uniform(0.015, 0.04) * max(np.ptp(quad, axis=0))
    stretch = rng.uniform(1.0, 2.5)
    angle = rng.uniform(0, np.pi)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx, dy = xx - centre[0], yy - centre[1]
    u = dx * math.cos(angle) + dy * math.sin(angle)
    v = -dx * math.sin(angle) + dy * math.cos(angle)
    d2 = (u / (radius * stretch)) ** 2 + (v / radius) ** 2
    return (rng.uniform(1.2, 2.5) * np.exp(-d2)).astype(np.float32)


def render(
    reference: np.ndarray,
    physical: tuple[float, float],
    cond: Conditions,
    rng: np.random.Generator,
    card: CardSpec | None = None,
) -> tuple[np.ndarray, np.ndarray, Conditions]:
    """The simulated photo (sRGB uint8, before JPEG), the work's corners in it, and the
    conditions as rendered (the coverage may have shrunk to fit). `card`: a calibration
    card on the work's plane beside it (ROADMAP 9.6c), kept inside the frame too."""
    ref_h, ref_w = reference.shape[:2]
    portrait = ref_h > ref_w
    size = (PHOTO_SHORT, PHOTO_LONG) if portrait else (PHOTO_LONG, PHOTO_SHORT)
    homography, quad, coverage = place_work(rng, (ref_w, ref_h), physical, size, cond)
    if card is not None:
        for _ in range(30):
            if _inside(project(homography @ card.to_ref, card.corners), size):
                break
            cond = replace(cond, coverage=coverage * 0.92)
            homography, quad, coverage = place_work(rng, (ref_w, ref_h), physical, size, cond)
        else:
            raise RuntimeError("could not fit the card in the frame")
    cond = replace(cond, coverage=coverage)

    work = cv2.warpPerspective(
        srgb_to_linear(reference), homography, size, flags=cv2.INTER_AREA,
        borderMode=cv2.BORDER_CONSTANT,
    )  # fmt: skip
    mask = cv2.warpPerspective(
        np.ones((ref_h, ref_w), np.float32), homography, size, flags=cv2.INTER_LINEAR
    )[..., None]
    back = background(rng, cond.background, size)
    # v2: its own random stream, so v1 renders exactly as before.
    needs_extra = cond.wall_rgb or cond.pattern or cond.frame
    extra = np.random.default_rng(rng.integers(2**63)) if needs_extra else None
    if cond.wall_rgb is not None:
        back = (
            back
            / np.maximum(back.mean(axis=(0, 1)), 1e-6)
            * srgb_to_linear(np.array([[cond.wall_rgb]], np.uint8))[0, 0]
        )
    if cond.pattern is not None and extra is not None:
        back = pattern_background(extra, cond.pattern, size)
    if cond.frame is not None and extra is not None:
        mat_pad = cond.mat[0] * max(ref_w, ref_h) if cond.mat is not None else 0.0
        back = draw_frame(extra, cond.frame, (ref_w, ref_h), mat_pad, homography, size, back)
    if cond.mat is not None:
        share, colour = cond.mat
        pad = share * max(ref_w, ref_h)
        shift = np.array([[1, 0, pad], [0, 1, pad], [0, 0, 1]], np.float64)
        mat_size = (round(ref_w + 2 * pad), round(ref_h + 2 * pad))
        mat_mask = cv2.warpPerspective(
            np.ones(mat_size[::-1], np.float32), homography @ np.linalg.inv(shift), size,
            flags=cv2.INTER_LINEAR,
        )[..., None]  # fmt: skip
        mat_rgb = srgb_to_linear(np.array([[colour]], np.uint8))[0, 0]
        back = mat_rgb * mat_mask + back * (1 - mat_mask)
    scene = work * mask + back * (1 - mask)
    if card is not None:
        to_photo = homography @ card.to_ref
        drawn = cv2.warpPerspective(card.image, to_photo, size, flags=cv2.INTER_LINEAR)
        ch, cw = card.image.shape[:2]
        on = cv2.warpPerspective(np.ones((ch, cw), np.float32), to_photo, size)[..., None]
        scene = drawn * on + scene * (1 - on)

    scene *= light_field(cond, size)[..., None]
    if card is not None and card.crosstalk is not None:
        scene = scene @ card.crosstalk.T.astype(np.float32)  # the camera's own colour
    gains = np.array(CASTS[cond.cast], np.float32)
    if cond.special_cast == "fluorescent":
        gains = np.array(FLUORESCENT, np.float32)
    cast = 1 + cond.cast_strength * (gains - 1)
    if cond.special_cast == "mixed":
        t = np.linspace(0, 1, size[0], dtype=np.float32)[None, :, None]
        warm = np.array(CASTS["lamp"], np.float32)
        cool = np.array(CASTS["shade"], np.float32)
        cast = (1 - t) * warm + t * cool
    scene *= cast
    if cond.glare:
        scene += glare_spot(rng, quad, size)[..., None] * mask

    photo = linear_to_srgb(scene)
    if cond.blur_sigma > 0:
        photo = cv2.GaussianBlur(photo, (0, 0), cond.blur_sigma)
    noisy = photo.astype(np.float32) + rng.normal(0, cond.noise_sigma, photo.shape)
    return np.clip(np.round(noisy), 0, 255).astype(np.uint8), quad, cond


# --- picture frames (training scenes only, ROADMAP 9.7) ---------------------------------

FRAME_STYLES = ("gold", "gold-ornate", "wood", "black", "silver", "white")
FRAME_BASE = {  # sRGB
    "gold": (196, 156, 78), "gold-ornate": (186, 146, 70), "wood": (92, 60, 38),
    "black": (30, 28, 27), "silver": (172, 170, 164), "white": (226, 222, 214),
}  # fmt: skip


def draw_frame_conditions(rng: np.random.Generator) -> tuple[float, str]:
    return float(rng.uniform(0.04, 0.16)), str(rng.choice(FRAME_STYLES))


def draw_frame(
    rng: np.random.Generator,
    frame: tuple[float, str],
    ref_size: tuple[int, int],
    inner_pad: float,
    homography: np.ndarray,
    size: tuple[int, int],
    back: np.ndarray,
) -> np.ndarray:
    """A picture frame on the wall round the work (and its mat), in linear RGB: a moulding
    with a profile across it (ridges, a bevel), grain or ornament along it, and a shadow
    on its inner edge. Drawn on the work's plane at a coarse scale, then warped."""
    share, style = frame
    ref_w, ref_h = ref_size
    width = share * max(ref_w, ref_h)
    pad = inner_pad + width
    scale = min(1.0, 900 / (max(ref_w, ref_h) + 2 * pad))  # the frame needs no fine detail
    fw, fh = round((ref_w + 2 * pad) * scale), round((ref_h + 2 * pad) * scale)
    ys, xs = np.mgrid[0:fh, 0:fw].astype(np.float32)
    to_edge = np.minimum.reduce([xs, ys, fw - 1 - xs, fh - 1 - ys])
    band = width * scale
    t = np.clip(to_edge / max(band, 1.0), 0, 1)  # 0 at the outer edge, 1 at the inner
    along = np.where(np.minimum(xs, fw - 1 - xs) < np.minimum(ys, fh - 1 - ys), ys, xs)

    ridges = int(rng.integers(1, 4))
    profile = 0.82 + 0.25 * np.sin(np.pi * ridges * t + rng.uniform(0, np.pi)) ** 2
    profile *= 1 - 0.35 * np.clip((t - 0.85) / 0.15, 0, 1)  # bevel into the shadow
    base = srgb_to_linear(np.array([[FRAME_BASE[style]]], np.uint8))[0, 0]
    tone = profile
    if style == "wood":
        grain = np.sin(along * rng.uniform(0.05, 0.2) + 3 * np.sin(along * 0.01))
        tone = tone * (1 + 0.12 * grain)
    if style == "gold-ornate":
        low = rng.normal(0, 1, (max(2, fh // 12), max(2, fw // 12))).astype(np.float32)
        ornament = cv2.resize(low, (fw, fh), interpolation=cv2.INTER_CUBIC)
        tone = tone * (1 + 0.35 * np.tanh(ornament)) * (0.75 + 0.5 * (ornament > 0.6))
    if style.startswith("gold"):
        tone = tone * (1 + 0.15 * np.sin(along * 0.02 + rng.uniform(0, 6)))  # sheen
    image = base * tone[..., None] * (1 + rng.normal(0, 0.03, (fh, fw, 1)).astype(np.float32))
    inside = to_edge >= band
    alpha = (~inside).astype(np.float32)
    shift = np.array([[scale, 0, pad * scale], [0, scale, pad * scale], [0, 0, 1]], np.float64)
    to_photo = homography @ np.linalg.inv(shift)
    drawn = cv2.warpPerspective(image.astype(np.float32), to_photo, size, flags=cv2.INTER_LINEAR)
    mask = cv2.warpPerspective(alpha, to_photo, size, flags=cv2.INTER_LINEAR)[..., None]
    # The frame's shadow on what is inside it (mat or work edge), a little way in.
    shadow = cv2.warpPerspective(
        cv2.GaussianBlur(alpha, (0, 0), max(1.0, band * 0.08)), to_photo, size,
        flags=cv2.INTER_LINEAR,
    )[..., None]  # fmt: skip
    back = back * (1 - 0.45 * np.clip(shadow - mask, 0, 1))
    return drawn * mask + back * (1 - mask)


# --- calibration card (ROADMAP 9.6c) ----------------------------------------------------

GREY_CARD_SHARE = 0.6  # of the samples; the others carry a ColorChecker
CHECKER_WIDTH_CM = 11.0  # a pocket-sized chart
CARD_PX_PER_MM = 6.0


@dataclass(frozen=True)
class CardSpec:
    kind: str  # grey | checker
    image: np.ndarray  # linear RGB, as printed or made
    to_ref: np.ndarray  # card pixels → the work's reference pixels (its plane)
    crosstalk: np.ndarray | None  # the camera's channel mixing, rows sum to 1
    info: dict[str, Any]

    @property
    def corners(self) -> np.ndarray:
        h, w = self.image.shape[:2]
        return np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float64)


def _inside(quad: np.ndarray, size: tuple[int, int]) -> bool:
    margin = FRAME_MARGIN * min(size)
    return bool(
        quad[:, 0].min() >= margin
        and quad[:, 1].min() >= margin
        and quad[:, 0].max() <= size[0] - margin
        and quad[:, 1].max() <= size[1] - margin
    )


def printed_card(rng: np.random.Generator) -> np.ndarray:
    """The printable card as a home printer makes it: the paper a little blue (optical
    brighteners), each grey tinted a little, all in linear RGB."""
    from pipeline.card import PATCH_GREYS, patch_boxes_mm, render_card

    card = srgb_to_linear(render_card(CARD_PX_PER_MM))
    card *= np.array([0.97, 0.97, 1.0], np.float32) * float(rng.uniform(0.85, 0.95))
    for grey, (x0, y0, x1, y1) in zip(PATCH_GREYS, patch_boxes_mm(), strict=True):
        if grey == 255:
            continue
        a, b = round(x0 * CARD_PX_PER_MM), round(y0 * CARD_PX_PER_MM)
        c, d = round(x1 * CARD_PX_PER_MM), round(y1 * CARD_PX_PER_MM)
        card[b:d, a:c] *= (1 + rng.normal(0, 0.012, 3)).astype(np.float32)
    return card


def draw_card(
    rng: np.random.Generator, ref_size: tuple[int, int], physical: tuple[float, float]
) -> CardSpec:
    """A card on the work's plane, beside one of its sides, a little turned."""
    from pipeline.card import CARD_MM, render_checker

    kind = "grey" if rng.random() < GREY_CARD_SHARE else "checker"
    if kind == "grey":
        image, width_cm = printed_card(rng), CARD_MM[0] / 10
    else:
        image = srgb_to_linear(render_checker(CARD_PX_PER_MM / 2))
        width_cm = CHECKER_WIDTH_CM
    ref_w, ref_h = ref_size
    px_per_cm = ref_w / physical[1]
    ch, cw = image.shape[:2]
    scale = width_cm * px_per_cm / cw
    card_w, card_h = cw * scale, ch * scale
    side = str(rng.choice(["right", "left", "below", "above"]))
    gap = float(rng.uniform(1.5, 5.0)) * px_per_cm
    along = float(rng.uniform(0, 1))
    if side in ("right", "left"):
        x = ref_w + gap if side == "right" else -gap - card_w
        y = along * max(ref_h - card_h, 0)
    else:
        y = ref_h + gap if side == "below" else -gap - card_h
        x = along * max(ref_w - card_w, 0)
    angle = math.radians(float(rng.uniform(-8, 8)))
    cos, sin = math.cos(angle) * scale, math.sin(angle) * scale
    centre = np.array([cw / 2, ch / 2])
    rotate = np.array([[cos, -sin, 0], [sin, cos, 0], [0, 0, 1]])
    to_ref = (
        np.array([[1, 0, x + card_w / 2], [0, 1, y + card_h / 2], [0, 0, 1]])
        @ rotate
        @ np.array([[1, 0, -centre[0]], [0, 1, -centre[1]], [0, 0, 1]])
    )
    crosstalk = None
    mixing = 0.0
    if rng.random() < 0.5:
        mixing = float(rng.uniform(0.04, 0.14))
        mix = rng.uniform(0.2, 1.0, (3, 3))
        np.fill_diagonal(mix, 0)
        mix /= mix.sum(axis=1, keepdims=True)
        crosstalk = (1 - mixing) * np.eye(3) + mixing * mix
    info = {"kind": kind, "side": side, "widthCm": round(width_cm, 1)}
    info["crosstalk"] = round(mixing, 3)
    return CardSpec(kind, image.astype(np.float32), to_ref, crosstalk, info)


# --- burst (ROADMAP 9.6b) ---------------------------------------------------------------

BURST_FRAMES = 3


def pose_homography(
    ref_size: tuple[int, int],
    physical: tuple[float, float],
    photo_size: tuple[int, int],
    r: np.ndarray,
    t: np.ndarray,
) -> np.ndarray:
    """Reference pixels → photo pixels for a camera pose (the plane's axes `r`, origin `t`)."""
    ref_w, ref_h = ref_size
    h_cm, w_cm = physical
    photo_w, photo_h = photo_size
    focal = 0.9 * max(photo_w, photo_h)
    k = np.array([[focal, 0, photo_w / 2], [0, focal, photo_h / 2], [0, 0, 1]])
    s = np.array([[w_cm / ref_w, 0, -w_cm / 2], [0, h_cm / ref_h, -h_cm / 2], [0, 0, 1]])
    homography = k @ np.column_stack([r[:, 0], r[:, 1], t]) @ s
    return homography / homography[2, 2]


def moved_camera(
    ref_size: tuple[int, int],
    physical: tuple[float, float],
    photo_size: tuple[int, int],
    cond: Conditions,
    offset: tuple[float, float],
    distance: float,
    shift_cm: float,
) -> tuple[np.ndarray, np.ndarray] | None:
    """The phone moved `shift_cm` along its own x axis and turned back to the work's
    centre: its homography and the work's quad, or None if the work leaves the frame."""
    ref_w, ref_h = ref_size
    photo_w, photo_h = photo_size
    r0 = rotation(cond.pitch, cond.yaw, cond.roll)
    t0 = np.array([offset[0], offset[1], distance])
    t1 = t0 - np.array([shift_cm, 0.0, 0.0])
    angle = math.atan2(t1[0], t1[2]) - math.atan2(t0[0], t0[2])
    corners = np.array([[0, 0], [ref_w, 0], [ref_w, ref_h], [0, ref_h]], dtype=np.float64)
    margin = FRAME_MARGIN * min(photo_w, photo_h)
    best = None
    for sign in (1.0, -1.0):  # whichever turn brings the work back to the middle
        c, s = math.cos(sign * angle), math.sin(sign * angle)
        turn = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        homography = pose_homography(ref_size, physical, photo_size, turn @ r0, turn @ t1)
        quad = project(homography, corners)
        off_centre = float(np.linalg.norm(quad.mean(axis=0) - (photo_w / 2, photo_h / 2)))
        if best is None or off_centre < best[0]:
            best = (off_centre, homography, quad)
    assert best is not None
    _, homography, quad = best
    inside = (
        quad[:, 0].min() >= margin
        and quad[:, 1].min() >= margin
        and quad[:, 0].max() <= photo_w - margin
        and quad[:, 1].max() <= photo_h - margin
    )
    return (homography, quad) if inside else None


def reference_glare(
    ref_size: tuple[int, int], centre: np.ndarray, radius: float, stretch: float,
    angle: float, gain: float,
) -> np.ndarray:  # fmt: skip
    """An elliptical specular highlight on the work, in reference pixels (additive, linear)."""
    ref_w, ref_h = ref_size
    yy, xx = np.mgrid[0:ref_h, 0:ref_w].astype(np.float32)
    dx, dy = xx - centre[0], yy - centre[1]
    u = dx * math.cos(angle) + dy * math.sin(angle)
    v = -dx * math.sin(angle) + dy * math.cos(angle)
    d2 = (u / (radius * stretch)) ** 2 + (v / radius) ** 2
    return (gain * np.exp(-d2)).astype(np.float32)


def render_burst(
    reference: np.ndarray,
    physical: tuple[float, float],
    cond: Conditions,
    rng: np.random.Generator,
) -> tuple[list[np.ndarray], list[np.ndarray], Conditions, dict[str, Any]]:
    """The burst's frames (sRGB uint8, before JPEG), the work's corners in each, the
    conditions as rendered and what the burst did (shifts, the glare's movement)."""
    ref_h, ref_w = reference.shape[:2]
    ref_size = (ref_w, ref_h)
    portrait = ref_h > ref_w
    size = (PHOTO_SHORT, PHOTO_LONG) if portrait else (PHOTO_LONG, PHOTO_SHORT)
    # The other frames: right, then left, by 8-15 % of the work's width, less if the work
    # would leave the frame; if even a small move does, the work is framed smaller.
    for _ in range(8):
        homography, quad, coverage, offset, distance = _place(rng, ref_size, physical, size, cond)
        cond = replace(cond, coverage=coverage)
        shifts, poses = [0.0], [(homography, quad)]
        for direction in (1.0, -1.0):
            shift = direction * float(rng.uniform(0.08, 0.15)) * physical[1]
            moved = None
            for _ in range(6):
                moved = moved_camera(ref_size, physical, size, cond, offset, distance, shift)
                if moved is not None:
                    break
                shift *= 0.8
            if moved is None:
                break
            shifts.append(shift)
            poses.append(moved)
        if len(poses) == BURST_FRAMES:
            break
        cond = replace(cond, coverage=cond.coverage * 0.9)
    else:
        raise RuntimeError("could not move the camera with the work in the frame")

    # The diffuse scene on a canvas round frame 0, so moved frames see the same wall.
    w, h = size
    pad = round(0.3 * max(w, h))
    canvas_size = (w + 2 * pad, h + 2 * pad)
    to_canvas = np.array([[1, 0, pad], [0, 1, pad], [0, 0, 1]], np.float64)
    on_canvas = to_canvas @ homography
    work = cv2.warpPerspective(
        srgb_to_linear(reference), on_canvas, canvas_size, flags=cv2.INTER_AREA,
        borderMode=cv2.BORDER_CONSTANT,
    )  # fmt: skip
    mask = cv2.warpPerspective(
        np.ones((ref_h, ref_w), np.float32), on_canvas, canvas_size, flags=cv2.INTER_LINEAR
    )[..., None]
    scene = work * mask + background(rng, cond.background, canvas_size) * (1 - mask)
    scene *= light_field(cond, canvas_size)[..., None]
    gains = np.array(CASTS[cond.cast], np.float32)
    scene *= 1 + cond.cast_strength * (gains - 1)

    # Glare: one or two highlights, each moving by `ratio` of the camera's shift.
    ratio = float(rng.uniform(0.3, 0.7))
    spots = []
    for _ in range(1 if rng.random() < 0.6 else 2):
        spots.append(
            {
                "centre": np.array([rng.uniform(0.2, 0.8) * ref_w, rng.uniform(0.2, 0.8) * ref_h]),
                "radius": float(rng.uniform(0.02, 0.06)) * max(ref_w, ref_h),
                "stretch": float(rng.uniform(1.0, 2.5)),
                "angle": float(rng.uniform(0, np.pi)),
                "gain": float(rng.uniform(1.2, 2.5)),
            }
        )
    px_per_cm = ref_w / physical[1]

    frames, quads = [], []
    for shift, (frame_h, frame_quad) in zip(shifts, poses, strict=True):
        canvas_to_frame = frame_h @ np.linalg.inv(homography) @ np.linalg.inv(to_canvas)
        lit = cv2.warpPerspective(scene, canvas_to_frame, size, flags=cv2.INTER_LINEAR)
        lit = lit * float(rng.uniform(0.96, 1.04))  # the phone's exposure varies a little
        glare = np.zeros((ref_h, ref_w), np.float32)
        for spot in spots:
            centre = spot["centre"] + np.array([ratio * shift * px_per_cm, 0.0])
            glare += reference_glare(
                ref_size, centre, spot["radius"], spot["stretch"], spot["angle"], spot["gain"]
            )
        lit += cv2.warpPerspective(glare, frame_h, size, flags=cv2.INTER_LINEAR)[..., None]
        photo = linear_to_srgb(lit)
        if cond.blur_sigma > 0:
            photo = cv2.GaussianBlur(photo, (0, 0), cond.blur_sigma)
        noisy = photo.astype(np.float32) + rng.normal(0, cond.noise_sigma, photo.shape)
        frames.append(np.clip(np.round(noisy), 0, 255).astype(np.uint8))
        quads.append(frame_quad)
    info = {
        "shiftsCm": [round(v, 2) for v in shifts],
        "glareRatio": round(ratio, 3),
        "spots": len(spots),
        "frameCorners": [[[round(float(x), 2), round(float(y), 2)] for x, y in q] for q in quads],
    }
    return frames, quads, cond, info


# --- dataset --------------------------------------------------------------------------


def sample_seed(key: str, index: int, seed: int) -> int:
    digest = hashlib.sha256(f"{seed}:{key}:{index}".encode()).digest()
    return int.from_bytes(digest[:8], "little")


def load_reference(path: Path) -> np.ndarray:
    from eval.dataset import read_rgb
    from eval.metrics import resize_long_edge

    return resize_long_edge(read_rgb(path), REFERENCE_LONG_EDGE)


def generate(
    source: Path, out: Path, per_work: int, seed: int, limit: int | None, variant: str = "v1"
) -> int:
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    entries = sorted(manifest["artworks"].values(), key=lambda e: e["key"])
    if limit is not None:
        entries = entries[:limit]
    count = 0
    for entry in entries:
        reference = load_reference(source / entry["file"])
        ref_h, ref_w = reference.shape[:2]
        for index in range(per_work):
            rng = np.random.default_rng(sample_seed(entry["key"], index, seed))
            # The size a person would type in: any width, the image's true proportion.
            width_cm = float(np.round(rng.uniform(20, 60), 1))
            physical = (float(np.round(width_cm * ref_h / ref_w, 1)), width_cm)
            surface = str(rng.choice(["paper", "canvas", "glass"], p=[0.55, 0.25, 0.2]))
            if variant == "burst":
                # Glossy works only: behind glass, or a varnished canvas.
                surface = "glass" if rng.random() < 0.6 else "canvas"
            cond = draw_conditions(rng, surface)
            if variant == "v2":
                v2_rng = np.random.default_rng(sample_seed(entry["key"], index, seed + 1000))
                cond = draw_v2(v2_rng, cond)
            burst: dict[str, Any] = {}
            card_info: dict[str, Any] = {}
            extra: list[str] = []
            if variant == "burst":
                cond = replace(cond, glare=True)
                frames, quads, cond, burst = render_burst(reference, physical, cond, rng)
                photo, quad = frames[0], quads[0]
            elif variant == "card":
                card_rng = np.random.default_rng(sample_seed(entry["key"], index, seed + 2000))
                spec = draw_card(card_rng, (ref_w, ref_h), physical)
                # Room for the card beside the work.
                cond = replace(cond, coverage=float(card_rng.uniform(0.4, 0.62)))
                photo, quad, cond = render(reference, physical, cond, rng, spec)
                frames = [photo]
                card_info = spec.info
            else:
                photo, quad, cond = render(reference, physical, cond, rng)
                frames = [photo]

            sample_id = f"{entry['key']}-{index}"
            folder = out / sample_id
            write_rgb(folder / "photo.jpg", photo, jpeg_quality=cond.jpeg_quality)
            for n, frame in enumerate(frames[1:], start=1):
                extra.append(f"frame-{n}.jpg")
                write_rgb(folder / extra[-1], frame, jpeg_quality=cond.jpeg_quality)
            write_rgb(folder / "reference.png", reference)
            src = entry["source"]
            save_label(
                folder,
                Label(
                    id=sample_id,
                    photo="photo.jpg",
                    reference="reference.png",
                    corners=quad,
                    physical_size=physical,
                    surface=surface,  # type: ignore[arg-type]
                    conditions={
                        "synthetic": f"synthetic-{variant}",
                        "seed": seed,
                        **cond.to_json(),
                        **({"burst": burst} if burst else {}),
                        **({"card": card_info} if card_info else {}),
                    },
                    source=f"{src['museum']} {src['objectId']}, {src['license']}",
                    frames=tuple(extra),
                ),
            )
            count += 1
        print(f"{entry['key']}: {per_work} sample(s)")
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source", type=Path, default=SEED_ASSETS)
    parser.add_argument("--variant", choices=VARIANTS, default="v1")
    parser.add_argument("--out", type=Path, help="default: eval/data/synthetic-<variant>")
    parser.add_argument("--per-work", type=int, default=2)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--limit", type=int, default=None, help="only the first N works")
    args = parser.parse_args()
    if not (args.source / "manifest.json").exists():
        raise SystemExit(f"no seed images in {args.source}; run `pnpm db:seed` first")
    out = args.out or DATA_DIR / f"synthetic-{args.variant}"
    count = generate(args.source, out, args.per_work, args.seed, args.limit, args.variant)
    print(f"{count} samples -> {out}")


if __name__ == "__main__":
    main()
