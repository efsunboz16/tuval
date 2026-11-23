"""Mark the corners of real photos, for the real dataset (eval/dataset.py format).

    uv run python -m eval.label_tool <folder of photos> [--out eval/data/real-v1]

Click the work's four corners (any order; the edge of the work, not the frame). A
`sources.json` in the photo folder ({"file.jpg": "who, where, licence"}) gives each photo
its own source; otherwise `--source` applies to all. Keys:
Enter saves and goes on, Backspace removes the last point, S skips the photo, Esc stops.
After the corners, the size (if known) and the surface are asked. Photos already labelled
in the output folder are skipped, so the tool can be stopped and resumed.

There is no scanner yet, so real samples have no reference image: they measure corner
detection and glare; colour accuracy waits for a reference (a grey card shot, later).
"""

from __future__ import annotations

import argparse
import base64
import json
import shutil
import tkinter as tk
from pathlib import Path
from tkinter import simpledialog

import cv2
import numpy as np

from eval.dataset import DATA_DIR, SURFACES, Label, read_rgb, save_label

VIEW_LONG_EDGE = 1000
PHOTO_SUFFIXES = {".jpg", ".jpeg", ".png"}


def parse_size(text: str | None) -> tuple[float, float] | None:
    """'42 x 30' or '42x30' or '42 30' (height × width, cm) → (42.0, 30.0)."""
    if not text or not text.strip():
        return None
    parts = text.lower().replace("×", " ").replace("x", " ").replace(",", ".").split()
    if len(parts) != 2:
        raise ValueError(f"expected height × width, got {text!r}")
    h, w = (float(p) for p in parts)
    if h <= 0 or w <= 0:
        raise ValueError("size must be positive")
    return h, w


def load_sources(folder: Path) -> dict[str, str]:
    """Per-photo sources (licence, author) from `sources.json`, if the folder has one."""
    path = folder / "sources.json"
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {str(k): str(v) for k, v in data.items()}


class Labeller:
    def __init__(self, root: tk.Tk, photo: np.ndarray):
        self.root = root
        h, w = photo.shape[:2]
        self.scale = min(1.0, VIEW_LONG_EDGE / max(h, w))
        view = cv2.resize(photo, (round(w * self.scale), round(h * self.scale)))
        ok, png = cv2.imencode(".png", cv2.cvtColor(view, cv2.COLOR_RGB2BGR))
        assert ok
        self.image = tk.PhotoImage(data=base64.b64encode(png.tobytes()))
        self.canvas = tk.Canvas(root, width=view.shape[1], height=view.shape[0])
        self.canvas.pack()
        self.canvas.create_image(0, 0, image=self.image, anchor="nw")
        self.points: list[tuple[float, float]] = []
        self.marks: list[int] = []
        self.result: str = "stop"
        self.canvas.bind("<Button-1>", self.click)
        root.bind("<Return>", lambda _: self.finish("save"))
        root.bind("<BackSpace>", lambda _: self.undo())
        root.bind("<s>", lambda _: self.finish("skip"))
        root.bind("<Escape>", lambda _: self.finish("stop"))

    def click(self, event: tk.Event) -> None:
        if len(self.points) == 4:
            return
        self.points.append((event.x / self.scale, event.y / self.scale))
        r = 6
        self.marks.append(
            self.canvas.create_oval(
                event.x - r, event.y - r, event.x + r, event.y + r, outline="#E9B02B", width=3
            )
        )

    def undo(self) -> None:
        if self.points:
            self.points.pop()
            self.canvas.delete(self.marks.pop())

    def finish(self, result: str) -> None:
        if result == "save" and len(self.points) != 4:
            return
        self.result = result
        self.root.quit()


def label_one(path: Path) -> tuple[str, np.ndarray | None]:
    root = tk.Tk()
    root.title(f"{path.name} - 4 köşe, Enter kaydet, Backspace geri al, S atla, Esc çık")
    labeller = Labeller(root, read_rgb(path))
    root.mainloop()
    points = np.array(labeller.points) if labeller.result == "save" else None
    root.destroy()
    return labeller.result, points


def ask_details() -> tuple[tuple[float, float] | None, str]:
    root = tk.Tk()
    root.withdraw()
    size = None
    while True:
        text = simpledialog.askstring("Boyut", "Yükseklik × genişlik (cm), bilmiyorsan boş bırak:")
        try:
            size = parse_size(text)
            break
        except ValueError:
            continue
    surface = ""
    while surface not in SURFACES:
        surface = (
            simpledialog.askstring("Yüzey", f"Yüzey ({' / '.join(SURFACES)}):") or "paper"
        ).strip()
    root.destroy()
    return size, surface


def main() -> None:
    parser = argparse.ArgumentParser(description="Label real photos for evaluation.")
    parser.add_argument("photos", type=Path)
    parser.add_argument("--out", type=Path, default=DATA_DIR / "real-v1")
    parser.add_argument("--source", default="", help="who took them, with which phone")
    args = parser.parse_args()

    photos = sorted(p for p in args.photos.iterdir() if p.suffix.lower() in PHOTO_SUFFIXES)
    sources = load_sources(args.photos)
    for path in photos:
        sample_id = path.stem
        folder = args.out / sample_id
        if (folder / "label.json").exists():
            continue
        result, points = label_one(path)
        if result == "stop":
            break
        if result == "skip" or points is None:
            continue
        size, surface = ask_details()
        folder.mkdir(parents=True, exist_ok=True)
        photo_name = "photo" + path.suffix.lower()
        shutil.copyfile(path, folder / photo_name)
        save_label(
            folder,
            Label.from_json({
                "id": sample_id,
                "photo": photo_name,
                "reference": None,
                "corners": points.tolist(),
                "physicalSize": None if size is None else {"h": size[0], "w": size[1]},
                "surface": surface,
                "conditions": {},
                "source": sources.get(path.name, args.source),
            }),
        )  # fmt: skip
        print(f"saved {sample_id}")


if __name__ == "__main__":
    main()
