"""Trains the work segmentation model on the scenes of train/make_data.py.

    uv run python -m train.train --epochs 30 --name seg-1

LR-ASPP MobileNetV3-Large (torchvision), its backbone pretrained on ImageNet, one output:
the work. The loss is binary cross-entropy weighted up in a band along the work's edge
(the corners come from the edge, not from the middle) plus soft Dice. Each scene is
seen landscape (portrait ones turned), at 512 × 384, through phone-like damage: exposure
and colour shifts, sharpening or blur, noise, JPEG. 5 % of the scenes are held out;
the best epoch by held-out corner error is kept in train/runs/<name>/best.pt.
"""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from torch.nn import functional
from torch.utils.data import DataLoader, Dataset
from torchvision.models import MobileNet_V3_Large_Weights
from torchvision.models.segmentation import lraspp_mobilenet_v3_large

from pipeline.segment import MEAN, STD, mask_to_quad

SCENES = Path(__file__).parent / "data" / "scenes"
RUNS = Path(__file__).parent / "runs"
INPUT = (512, 384)  # width, height
EDGE_BAND = 6  # pixels either side of the edge, at the input size
EDGE_WEIGHT = 4.0
QUAD_PARAMS = {"threshold": 0.5, "minShare": 0.01}


def build_model() -> torch.nn.Module:
    return lraspp_mobilenet_v3_large(
        weights=None, weights_backbone=MobileNet_V3_Large_Weights.IMAGENET1K_V1, num_classes=1
    )


def _damage(image: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """A phone's ways of changing a photo, on sRGB uint8 (at the input size: cheap)."""
    gamma = float(rng.uniform(0.75, 1.3))  # exposure curve
    balance = rng.uniform(0.9, 1.1, 3)  # white balance
    levels = np.arange(256) / 255.0
    luts = [np.clip(levels**gamma * b * 255, 0, 255).astype(np.uint8) for b in balance]
    x = cv2.merge([cv2.LUT(image[..., c], luts[c]) for c in range(3)])
    saturation = float(rng.uniform(0.7, 1.35))
    grey = cv2.cvtColor(cv2.cvtColor(x, cv2.COLOR_RGB2GRAY), cv2.COLOR_GRAY2RGB)
    x = cv2.addWeighted(x, saturation, grey, 1 - saturation, 0)
    roll = rng.random()
    if roll < 0.3:  # phone sharpening
        amount = float(rng.uniform(0.3, 1.0))
        soft = cv2.GaussianBlur(x, (0, 0), float(rng.uniform(0.8, 2.0)))
        x = cv2.addWeighted(x, 1.0 + amount, soft, -amount, 0)
    elif roll < 0.5:
        x = cv2.GaussianBlur(x, (0, 0), float(rng.uniform(0.5, 1.5)))
    if rng.random() < 0.5:
        noise = rng.normal(0, float(rng.uniform(1, 6)), x.shape).astype(np.float32)
        x = cv2.add(x.astype(np.float32), noise)
        x = np.clip(x, 0, 255).astype(np.uint8)
    if rng.random() < 0.5:
        ok, buffer = cv2.imencode(".jpg", x, [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(40, 90))])
        if ok:
            x = cv2.imdecode(buffer, cv2.IMREAD_UNCHANGED)
    return x


def _worker_init(_: int) -> None:
    # One thread per loader worker: eight workers × OpenCV's own pool fought for the CPU.
    cv2.setNumThreads(1)
    torch.set_num_threads(1)


class Scenes(Dataset):
    def __init__(self, names: list[str], train: bool) -> None:
        self.names, self.train = names, train

    def __len__(self) -> int:
        return len(self.names)

    def __getitem__(self, index: int):
        name = self.names[index]
        image = cv2.cvtColor(cv2.imread(str(SCENES / f"{name}.jpg")), cv2.COLOR_BGR2RGB)
        mask = cv2.imread(str(SCENES / f"{name}.png"), cv2.IMREAD_GRAYSCALE)
        if image.shape[0] > image.shape[1]:
            image, mask = np.rot90(image).copy(), np.rot90(mask).copy()
        rng = np.random.default_rng() if self.train else np.random.default_rng(index)
        if self.train:
            if rng.random() < 0.5:
                image, mask = image[:, ::-1].copy(), mask[:, ::-1].copy()
            if rng.random() < 0.5:
                image, mask = image[::-1].copy(), mask[::-1].copy()
        image = cv2.resize(image, INPUT, interpolation=cv2.INTER_AREA)
        mask = cv2.resize(mask, INPUT, interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
        if self.train:
            image = _damage(image, rng)
        hard = (mask > 0.5).astype(np.uint8)
        edge = cv2.morphologyEx(hard, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
        band = cv2.dilate(edge, np.ones((2 * EDGE_BAND + 1,) * 2, np.uint8))
        weight = 1.0 + EDGE_WEIGHT * band.astype(np.float32)
        x = (image.astype(np.float32) / 255.0 - MEAN) / STD
        return (
            torch.from_numpy(x.transpose(2, 0, 1).copy()),
            torch.from_numpy(mask[None]),
            torch.from_numpy(weight[None]),
        )


def loss_fn(logits: torch.Tensor, target: torch.Tensor, weight: torch.Tensor) -> torch.Tensor:
    bce = functional.binary_cross_entropy_with_logits(logits, target, weight=weight)
    prob = torch.sigmoid(logits)
    inter = (prob * target).sum(dim=(1, 2, 3))
    dice = 1 - (2 * inter + 1) / (prob.sum(dim=(1, 2, 3)) + target.sum(dim=(1, 2, 3)) + 1)
    return bce + dice.mean()


def _true_quad(mask: np.ndarray) -> np.ndarray | None:
    quad, _ = mask_to_quad(mask, QUAD_PARAMS)
    return quad


@torch.no_grad()
def evaluate(model: torch.nn.Module, loader: DataLoader, device: str) -> dict[str, float]:
    model.eval()
    ious, errors, total = [], [], 0.0
    for x, target, weight in loader:
        x, target, weight = x.to(device), target.to(device), weight.to(device)
        with torch.autocast(device, dtype=torch.bfloat16):
            logits = model(x)["out"]
        total += float(loss_fn(logits.float(), target, weight)) * len(x)
        prob = torch.sigmoid(logits.float()).cpu().numpy()[:, 0]
        truth = target.cpu().numpy()[:, 0]
        for p, t in zip(prob, truth, strict=True):
            hard_p, hard_t = p >= 0.5, t >= 0.5
            union = (hard_p | hard_t).sum()
            ious.append(float((hard_p & hard_t).sum() / union) if union else 1.0)
            got, want = mask_to_quad(p, QUAD_PARAMS)[0], _true_quad(t)
            if want is None:
                continue
            diagonal = math.hypot(*INPUT)
            error = (
                0.10 if got is None else float(np.linalg.norm(got - want, axis=1).mean() / diagonal)
            )
            errors.append(100 * min(error, 0.10))
    return {
        "loss": total / len(loader.dataset),
        "iou": float(np.mean(ious)),
        "cornerPct": float(np.mean(errors)),
    }


def _progress(
    out: Path, epoch: int, epochs: int, step: int, steps: int, loss: float, began: float
) -> None:
    """Where training is, for train/monitor.py."""
    state = {
        "epoch": epoch, "epochs": epochs, "step": step, "steps": steps,
        "loss": round(loss, 4), "began": began, "updated": time.time(),
    }  # fmt: skip
    (out / "progress.json").write_text(json.dumps(state), encoding="utf-8")


@torch.no_grad()
def _preview(model: torch.nn.Module, held: Scenes, device: str, path: Path) -> None:
    """Six held-out scenes: the true outline blue, the model's orange (train/monitor.py)."""
    model.eval()
    tiles = []
    for index in range(0, min(len(held), 6 * 7), 7):
        x, target, _ = held[index]
        with torch.autocast(device, dtype=torch.bfloat16):
            logits = model(x[None].to(device))["out"]
        prob = torch.sigmoid(logits.float())[0, 0].cpu().numpy()
        image = x.numpy().transpose(1, 2, 0) * STD + MEAN
        tile = cv2.cvtColor(np.clip(image * 255, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
        for mask, colour in ((target[0].numpy(), (224, 125, 37)), (prob, (48, 114, 244))):
            contours, _ = cv2.findContours(
                (mask >= 0.5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
            )
            cv2.drawContours(tile, contours, -1, colour, 2, cv2.LINE_AA)
        tiles.append(cv2.resize(tile, (320, 240), interpolation=cv2.INTER_AREA))
    while len(tiles) % 3:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[i : i + 3]) for i in range(0, len(tiles), 3)]
    cv2.imwrite(str(path), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 85])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--name", default="seg-1")
    parser.add_argument("--limit", type=int, default=None, help="only the first N scenes")
    parser.add_argument("--init", default=None, help="start from this run's best.pt")
    args = parser.parse_args()

    names = sorted(p.stem for p in SCENES.glob("*.png"))[: args.limit]
    held = [n for i, n in enumerate(names) if i % 20 == 0]
    train_names = [n for i, n in enumerate(names) if i % 20 != 0]
    device = "cuda" if torch.cuda.is_available() else "cpu"
    torch.backends.cudnn.benchmark = True
    train_loader = DataLoader(
        Scenes(train_names, True), args.batch, shuffle=True, num_workers=args.workers,
        drop_last=True, persistent_workers=True, pin_memory=True, worker_init_fn=_worker_init,
    )  # fmt: skip
    held_loader = DataLoader(
        Scenes(held, False), args.batch, num_workers=args.workers, persistent_workers=True,
        worker_init_fn=_worker_init,
    )  # fmt: skip
    model = build_model()
    if args.init:
        state = torch.load(RUNS / args.init / "best.pt", map_location="cpu", weights_only=True)
        model.load_state_dict(state)
    model = model.to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    steps = args.epochs * len(train_loader)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=args.lr, total_steps=steps, pct_start=0.1
    )
    out = RUNS / args.name
    out.mkdir(parents=True, exist_ok=True)
    history, best = [], math.inf
    print(f"{len(train_names)} train, {len(held)} held out, {device}", flush=True)
    began = time.time()
    for epoch in range(1, args.epochs + 1):
        model.train()
        started, running = time.perf_counter(), 0.0
        for step, (x, target, weight) in enumerate(train_loader, start=1):
            if step % 10 == 0 or step == 1:
                _progress(out, epoch, args.epochs, step, len(train_loader), running / step, began)
            x, target, weight = (t.to(device, non_blocking=True) for t in (x, target, weight))
            with torch.autocast(device, dtype=torch.bfloat16):
                logits = model(x)["out"]
            loss = loss_fn(logits.float(), target, weight)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            scheduler.step()
            running += float(loss)
        scores = evaluate(model, held_loader, device)
        scores.update(epoch=epoch, train=running / len(train_loader))
        scores["seconds"] = round(time.perf_counter() - started)
        history.append(scores)
        _preview(model, held_loader.dataset, device, out / "preview.jpg")
        if scores["cornerPct"] < best:
            best = scores["cornerPct"]
            torch.save(model.state_dict(), out / "best.pt")
        print(json.dumps({k: round(v, 4) for k, v in scores.items()}), flush=True)
        (out / "history.json").write_text(json.dumps(history, indent=1), encoding="utf-8")
    print(f"best held-out corner error {best:.3f} % -> {out / 'best.pt'}")


if __name__ == "__main__":
    main()
