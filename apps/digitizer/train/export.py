"""Exports a trained segmentation model to ONNX for the service (pipeline/segment.py).

    uv run python -m train.export --run seg-1 --out work-seg-1.onnx

The graph takes any height and width (multiples of 32) and returns logits. Before
writing, ONNX Runtime's output is checked against PyTorch's on random inputs of a few
sizes: the service must see what training measured.
"""

from __future__ import annotations

import argparse
import hashlib
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch

from pipeline.segment import MODELS_DIR
from train.train import RUNS, build_model


class Logits(torch.nn.Module):
    """The model's "out" head only: one tensor in, one out."""

    def __init__(self, model: torch.nn.Module) -> None:
        super().__init__()
        self.model = model

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.model(x)["out"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--run", default="seg-1")
    parser.add_argument("--out", default="work-seg-1.onnx")
    args = parser.parse_args()

    model = build_model()
    state = torch.load(RUNS / args.run / "best.pt", map_location="cpu", weights_only=True)
    model.load_state_dict(state)
    wrapped = Logits(model).eval()
    out = MODELS_DIR / args.out
    out.parent.mkdir(parents=True, exist_ok=True)
    example = torch.randn(1, 3, 384, 512)
    torch.onnx.export(
        wrapped,
        (example,),
        str(out),
        input_names=["image"],
        output_names=["logits"],
        dynamic_axes={"image": {2: "height", 3: "width"}, "logits": {2: "height", 3: "width"}},
        opset_version=18,
        dynamo=False,
    )
    session = ort.InferenceSession(str(out), providers=["CPUExecutionProvider"])
    worst = 0.0
    for h, w in ((384, 512), (512, 384), (288, 512), (512, 512)):
        x = torch.randn(1, 3, h, w)
        with torch.no_grad():
            expected = wrapped(x).numpy()
        (got,) = session.run(None, {"image": x.numpy()})
        worst = max(worst, float(np.abs(got - expected).max()))
    if worst > 1e-3:
        raise SystemExit(f"ONNX output differs from PyTorch by {worst:.2e}")
    digest = hashlib.sha256(Path(out).read_bytes()).hexdigest()
    size_mb = out.stat().st_size / 1e6
    print(f"{out} ({size_mb:.1f} MB), max difference {worst:.1e}, sha256 {digest}")


if __name__ == "__main__":
    main()
