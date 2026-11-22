"""Synthetic dataset: public-domain works photographed by a simulated phone.

Without a scanner there are no true references for real photos yet, so the first set is
made: each work (seed/assets, museum images) is placed on a wall or table, seen by a
pinhole camera at an angle, lit unevenly, given a colour cast, noise, blur, sometimes a
glare spot, and saved as JPEG. The truth (corners, colours) is known exactly, so every
run is comparable. Real photos keep the same format (eval/dataset.py) and are reported
apart: a simulation does not have a real phone's HDR or sharpening.

    uv run python -m eval.synth            # → eval/data/synthetic-v1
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

    def to_json(self) -> dict[str, Any]:
        return {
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
        }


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
            return homography, quad, coverage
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
    return np.clip(cond.exposure * gradient * (1 - cond.vignette * r2), 0.05, None)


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
) -> tuple[np.ndarray, np.ndarray, Conditions]:
    """The simulated photo (sRGB uint8, before JPEG), the work's corners in it, and the
    conditions as rendered (the coverage may have shrunk to fit)."""
    ref_h, ref_w = reference.shape[:2]
    portrait = ref_h > ref_w
    size = (PHOTO_SHORT, PHOTO_LONG) if portrait else (PHOTO_LONG, PHOTO_SHORT)
    homography, quad, coverage = place_work(rng, (ref_w, ref_h), physical, size, cond)
    cond = replace(cond, coverage=coverage)

    work = cv2.warpPerspective(
        srgb_to_linear(reference), homography, size, flags=cv2.INTER_AREA,
        borderMode=cv2.BORDER_CONSTANT,
    )  # fmt: skip
    mask = cv2.warpPerspective(
        np.ones((ref_h, ref_w), np.float32), homography, size, flags=cv2.INTER_LINEAR
    )[..., None]
    scene = work * mask + background(rng, cond.background, size) * (1 - mask)

    scene *= light_field(cond, size)[..., None]
    gains = np.array(CASTS[cond.cast], np.float32)
    scene *= 1 + cond.cast_strength * (gains - 1)
    if cond.glare:
        scene += glare_spot(rng, quad, size)[..., None] * mask

    photo = linear_to_srgb(scene)
    if cond.blur_sigma > 0:
        photo = cv2.GaussianBlur(photo, (0, 0), cond.blur_sigma)
    noisy = photo.astype(np.float32) + rng.normal(0, cond.noise_sigma, photo.shape)
    return np.clip(np.round(noisy), 0, 255).astype(np.uint8), quad, cond


# --- dataset --------------------------------------------------------------------------


def sample_seed(key: str, index: int, seed: int) -> int:
    digest = hashlib.sha256(f"{seed}:{key}:{index}".encode()).digest()
    return int.from_bytes(digest[:8], "little")


def load_reference(path: Path) -> np.ndarray:
    from eval.dataset import read_rgb
    from eval.metrics import resize_long_edge

    return resize_long_edge(read_rgb(path), REFERENCE_LONG_EDGE)


def generate(source: Path, out: Path, per_work: int, seed: int, limit: int | None) -> int:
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
            cond = draw_conditions(rng, surface)
            photo, quad, cond = render(reference, physical, cond, rng)

            sample_id = f"{entry['key']}-{index}"
            folder = out / sample_id
            write_rgb(folder / "photo.jpg", photo, jpeg_quality=cond.jpeg_quality)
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
                    conditions={"synthetic": SYNTH_VERSION, "seed": seed, **cond.to_json()},
                    source=f"{src['museum']} {src['objectId']}, {src['license']}",
                ),
            )
            count += 1
        print(f"{entry['key']}: {per_work} sample(s)")
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source", type=Path, default=SEED_ASSETS)
    parser.add_argument("--out", type=Path, default=DATA_DIR / SYNTH_VERSION)
    parser.add_argument("--per-work", type=int, default=2)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--limit", type=int, default=None, help="only the first N works")
    args = parser.parse_args()
    if not (args.source / "manifest.json").exists():
        raise SystemExit(f"no seed images in {args.source}; run `pnpm db:seed` first")
    count = generate(args.source, args.out, args.per_work, args.seed, args.limit)
    print(f"{count} samples -> {args.out}")


if __name__ == "__main__":
    main()
