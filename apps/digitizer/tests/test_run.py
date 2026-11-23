import json

import numpy as np
import pytest

from eval import metrics, run, synth
from eval.dataset import Label, save_label, write_rgb


@pytest.fixture(autouse=True)
def no_lpips(monkeypatch):
    """LPIPS is optional and slow; these tests are about the run, not the metric."""
    monkeypatch.setattr(metrics, "_lpips_model", lambda: None)


def make_dataset(folder, pattern, count=2):
    for i in range(count):
        rng = np.random.default_rng(i)
        cond = synth.draw_conditions(rng, "paper")
        photo, quad, _ = synth.render(pattern, (30.0, 40.0), cond, rng)
        sample = folder / f"s{i}"
        write_rgb(sample / "photo.jpg", photo)
        write_rgb(sample / "reference.png", pattern)
        save_label(sample, Label(f"s{i}", "photo.jpg", "reference.png", quad, (30.0, 40.0),
                                 "paper", cond.to_json()))  # fmt: skip


def test_run_and_report(tmp_path, pattern):
    make_dataset(tmp_path / "set", pattern)
    rows = run.run(tmp_path / "set", ["v0_default", "v0_manual"], progress=lambda _: None)
    assert len(rows) == 4
    summary = run.summarise(rows)
    assert summary["v0_manual"]["corner_error_pct"] == 0
    assert summary["v0_default"]["corner_error_pct"] > summary["v0_manual"]["corner_error_pct"]
    assert summary["v0_manual"]["ssim"] > summary["v0_default"]["ssim"]

    meta = {"version": "t", "date": "2026-01-01", "commit": "x", "dataset": "set",
            "samples": 2, "methods": ["v0_default", "v0_manual"], "lpips": False}  # fmt: skip
    worse = {"v0_manual": {**summary["v0_manual"], "delta_e_mean": 0.0}}
    text = run.report_markdown(rows, meta, worse)
    assert "## Özet" in text and "`v0_manual`" in text
    assert "KÖTÜ" in text  # ΔE got worse than the made-up earlier 0.0
    assert "## Koşula göre: cast" in text

    paired = run.report_markdown(rows, meta, None, [("v0_manual", "v0_default"), ("x", "y")])
    section = paired.split("## Temele göre")[1].split("##")[0]
    assert "`v0_manual` ↔ `v0_default`" in section and "iyi" in section
    assert "`x`" not in section  # pairs of methods that did not run are left out


def test_failed_sample_is_reported_not_fatal(tmp_path, pattern):
    make_dataset(tmp_path / "set", pattern, count=1)
    external = "external:" + str(tmp_path / "none")
    rows = run.run(tmp_path / "set", [external], progress=lambda _: None)
    assert rows[0].error is not None
    meta = {"version": "t", "date": "d", "commit": "x", "dataset": "set", "samples": 1,
            "methods": [external], "lpips": False}  # fmt: skip
    assert "## Hatalar" in run.report_markdown(rows, meta, None)
    json.dumps([vars(r) for r in rows])
