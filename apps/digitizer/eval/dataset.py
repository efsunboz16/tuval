"""Dataset format (docs/DIGITIZATION.md §6).

A dataset is a folder of samples, one folder each:

    eval/data/<dataset>/<sample-id>/
        photo.jpg        the phone photo (or a synthetic one)
        reference.png    the work as it really is, upright and flat (optional for real sets)
        label.json       see `Label`

label.json:

    {
      "id": "aic-16733-0",
      "photo": "photo.jpg",
      "reference": "reference.png" | null,
      "corners": [[x, y], [x, y], [x, y], [x, y]],   # TL, TR, BR, BL in photo pixels
      "physicalSize": {"h": 42.0, "w": 30.0} | null,  # centimetres
      "surface": "paper" | "canvas" | "glass",
      "conditions": {...},                             # free-form: light, phone, framing
      "source": "...",                                 # where the work or photo came from
      "frames": ["frame-1.jpg", "frame-2.jpg"]         # optional: a burst's other frames
    }

A burst (ROADMAP 9.6b) is `photo` plus `frames`, taken a little apart for glare; the
corners are the photo's, as the app's first frame is the one the corners belong to.

Corners are the edges of the work itself, not the frame or mount.
"""

from __future__ import annotations

import json
import re
import zlib
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

import cv2
import numpy as np

Surface = Literal["paper", "canvas", "glass"]
SURFACES: tuple[Surface, ...] = ("paper", "canvas", "glass")

DATA_DIR = Path(__file__).parent / "data"


@dataclass(frozen=True)
class Label:
    id: str
    photo: str
    reference: str | None
    corners: np.ndarray  # (4, 2) float64, TL TR BR BL
    physical_size: tuple[float, float] | None  # (h, w) cm
    surface: Surface
    conditions: dict[str, Any] = field(default_factory=dict)
    source: str = ""
    frames: tuple[str, ...] = ()  # a burst's frames after `photo`

    def to_json(self) -> dict[str, Any]:
        burst = {"frames": list(self.frames)} if self.frames else {}
        return {
            "id": self.id,
            "photo": self.photo,
            "reference": self.reference,
            "corners": [[round(float(x), 2), round(float(y), 2)] for x, y in self.corners],
            "physicalSize": (
                None
                if self.physical_size is None
                else {"h": self.physical_size[0], "w": self.physical_size[1]}
            ),
            "surface": self.surface,
            "conditions": self.conditions,
            "source": self.source,
        } | burst

    @staticmethod
    def from_json(data: dict[str, Any]) -> Label:
        corners = np.asarray(data["corners"], dtype=np.float64)
        if corners.shape != (4, 2):
            raise ValueError(f"{data.get('id')}: corners must be 4 points, got {corners.shape}")
        surface = data.get("surface", "paper")
        if surface not in SURFACES:
            raise ValueError(f"{data.get('id')}: unknown surface {surface!r}")
        size = data.get("physicalSize")
        return Label(
            id=str(data["id"]),
            photo=str(data.get("photo", "photo.jpg")),
            reference=data.get("reference"),
            corners=order_corners(corners),
            physical_size=None if size is None else (float(size["h"]), float(size["w"])),
            surface=surface,
            conditions=dict(data.get("conditions", {})),
            source=str(data.get("source", "")),
            frames=tuple(str(f) for f in data.get("frames", [])),
        )


@dataclass(frozen=True)
class Sample:
    folder: Path
    label: Label

    def photo(self) -> np.ndarray:
        return read_rgb(self.folder / self.label.photo)

    def burst(self) -> list[np.ndarray]:
        """The photo and, for a burst, its other frames, in order."""
        return [self.photo()] + [read_rgb(self.folder / f) for f in self.label.frames]

    def reference(self) -> np.ndarray | None:
        if self.label.reference is None:
            return None
        return read_rgb(self.folder / self.label.reference)


def order_corners(points: np.ndarray) -> np.ndarray:
    """TL, TR, BR, BL, whatever order they were clicked in."""
    pts = np.asarray(points, dtype=np.float64).reshape(4, 2)
    centre = pts.mean(axis=0)
    angles = np.arctan2(pts[:, 1] - centre[1], pts[:, 0] - centre[0])
    pts = pts[np.argsort(angles)]  # clockwise in image coordinates (y down), starting near -pi
    start = int(np.argmin(pts.sum(axis=1)))  # top-left has the smallest x + y
    return np.roll(pts, -start, axis=0)


def read_rgb(path: Path) -> np.ndarray:
    data = np.fromfile(str(path), dtype=np.uint8)  # unicode-safe on Windows
    image = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"cannot read image {path}")
    return cv2.cvtColor(image, cv2.COLOR_BGR2RGB)


def write_rgb(path: Path, image: np.ndarray, jpeg_quality: int = 92) -> None:
    ext = path.suffix.lower()
    params = [cv2.IMWRITE_JPEG_QUALITY, jpeg_quality] if ext in (".jpg", ".jpeg") else []
    ok, encoded = cv2.imencode(ext, cv2.cvtColor(image, cv2.COLOR_RGB2BGR), params)
    if not ok:
        raise ValueError(f"cannot encode {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    encoded.tofile(str(path))


SPLITS = ("a", "b")


def work_key(sample_id: str) -> str:
    """The work a sample shows: synthetic ids end in -<n> (one or two digits), one per
    rendering of a work. Other ids (commons-001) are a work each."""
    return re.sub(r"-\d{1,2}$", "", sample_id)


def split_of(sample_id: str) -> str:
    """'a' (parameters are tuned on it) or 'b' (reported on it), fixed by the work, so two
    photos of one work never sit on both sides."""
    return SPLITS[zlib.crc32(work_key(sample_id).encode()) % 2]


def load_dataset(folder: Path, split: str | None = None) -> Iterator[Sample]:
    """Every sample folder with a label.json, sorted by id; with `split`, only that half."""
    for label_path in sorted(folder.glob("*/label.json")):
        data = json.loads(label_path.read_text(encoding="utf-8"))
        sample = Sample(folder=label_path.parent, label=Label.from_json(data))
        if split is None or split_of(sample.label.id) == split:
            yield sample


def save_label(folder: Path, label: Label) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    text = json.dumps(label.to_json(), ensure_ascii=False, indent=2) + "\n"
    (folder / "label.json").write_text(text, encoding="utf-8", newline="\n")
