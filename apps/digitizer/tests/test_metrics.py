import numpy as np
import pytest

from eval import metrics
from eval.metrics import corner_error_pct, delta_e_2000, glare_area_pct, ssim


def test_corner_error_is_share_of_diagonal():
    truth = np.array([[0, 0], [300, 0], [300, 400], [0, 400]], float)
    pred = truth.copy()
    pred[0] += (30, 40)  # one corner 50 px off
    # mean distance 12.5 px over a 500 px diagonal
    assert corner_error_pct(pred, truth, 300, 400) == pytest.approx(2.5)
    assert corner_error_pct(truth, truth, 300, 400) == 0


def test_identical_images_are_perfect(pattern):
    assert ssim(pattern, pattern) == pytest.approx(1.0)
    mean, p95 = delta_e_2000(pattern, pattern)
    assert mean == pytest.approx(0, abs=1e-6)
    assert p95 == pytest.approx(0, abs=1e-6)


def test_colour_cast_raises_delta_e(pattern):
    warm = np.clip(pattern.astype(int) * [1.15, 1.0, 0.8], 0, 255).astype(np.uint8)
    slight = np.clip(pattern.astype(int) + 2, 0, 255).astype(np.uint8)
    assert delta_e_2000(warm, pattern)[0] > 5
    assert delta_e_2000(slight, pattern)[0] < 2
    assert delta_e_2000(warm, pattern)[1] >= delta_e_2000(warm, pattern)[0]


def test_wrong_aspect_counts_as_error(pattern):
    # Output with the wrong proportions (a quarter missing) is stretched, so it misaligns.
    cropped = np.ascontiguousarray(pattern[:, :300])
    assert ssim(cropped, pattern) < 0.8
    assert delta_e_2000(cropped, pattern)[0] > delta_e_2000(pattern, pattern)[0] + 3


def test_glare_counts_blown_blobs_only(pattern):
    assert glare_area_pct(pattern) == 0
    spot = pattern.copy()
    spot[100:150, 100:200] = 255  # 5000 px of 120000
    assert glare_area_pct(spot) == pytest.approx(5000 / 120000 * 100, rel=0.01)
    speck = pattern.copy()
    speck[5, 5] = 255  # texture, not glare
    assert glare_area_pct(speck) == 0


def test_lpips_is_optional(pattern, monkeypatch):
    monkeypatch.setattr(metrics, "_lpips_model", lambda: None)
    assert metrics.lpips_distance(pattern, pattern) is None
