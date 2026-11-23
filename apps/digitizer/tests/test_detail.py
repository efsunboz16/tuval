import numpy as np
import pytest

from pipeline.detail import enhance_detail, noise_sigma
from pipeline.params import load_params

S6 = load_params("1.0.0")["S6"]


@pytest.mark.parametrize("sigma", [2.0, 5.0])
def test_noise_estimate(sigma):
    rng = np.random.default_rng(1)
    flat = np.clip(128 + rng.normal(0, sigma, (300, 300)), 0, 255).astype(np.uint8)
    assert noise_sigma(flat) == pytest.approx(sigma, rel=0.15)


def test_sharpening_makes_no_halo(pattern):
    out, notes = enhance_detail(pattern, S6)
    assert notes["applied"] is True
    import cv2

    kernel = np.ones((3, 3), np.uint8)
    assert (out >= cv2.erode(pattern, kernel)).all()
    assert (out <= cv2.dilate(pattern, kernel)).all()


def test_denoises_only_noisy_photos(pattern):
    _, quiet = enhance_detail(pattern, S6)
    assert "denoise" not in quiet
    rng = np.random.default_rng(2)
    noisy = np.clip(pattern + rng.normal(0, 8, pattern.shape), 0, 255).astype(np.uint8)
    out, notes = enhance_detail(noisy, S6)
    assert "denoise" in notes
    assert noise_sigma(out[..., 1]) < noise_sigma(noisy[..., 1])


def test_can_be_switched_off(pattern):
    out, notes = enhance_detail(pattern, {**S6, "enabled": False})
    assert out is pattern
    assert notes == {"applied": False, "reason": "off"}
