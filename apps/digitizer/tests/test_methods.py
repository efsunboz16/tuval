import numpy as np
import pytest

from eval.dataset import Label, Sample
from eval.methods import (
    APP_START_INSET,
    default_quad,
    output_size,
    resolve,
    v0_default,
    v0_manual,
    warp_quad,
)
from eval.metrics import delta_e_2000, ssim


def test_default_quad_matches_the_app():
    # homography.ts defaultQuad(1000, 800, 0.04)
    quad = default_quad(1000, 800, APP_START_INSET)
    assert quad.tolist() == [[40, 32], [960, 32], [960, 768], [40, 768]]


def test_output_size_takes_the_longer_sides_and_caps():
    quad = np.array([[0, 0], [100, 10], [110, 210], [5, 200]], float)
    w, h = output_size(quad, 4096)
    assert w == round(max(np.hypot(100, 10), np.hypot(105, 10)))
    assert h == round(max(np.hypot(5, 200), np.hypot(10, 200)))
    assert max(output_size(quad * 100, 4096)) == 4096


def sample_for(photo_corners):
    label = Label("s", "photo.jpg", None, np.asarray(photo_corners, float), None, "paper")
    return Sample(folder=None, label=label)  # type: ignore[arg-type]


def test_v0_manual_undoes_a_known_perspective(pattern):
    import cv2

    h, w = pattern.shape[:2]
    quad = np.array([[60, 40], [520, 70], [500, 400], [80, 380]], np.float32)
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    matrix = cv2.getPerspectiveTransform(src, quad)
    photo = cv2.warpPerspective(pattern, matrix, (600, 450), flags=cv2.INTER_CUBIC)

    result = v0_manual(sample_for(quad), photo)
    assert ssim(result.image, pattern) > 0.85
    assert delta_e_2000(result.image, pattern)[0] < 3

    worse = v0_default(sample_for(quad), photo)
    assert ssim(worse.image, pattern) < ssim(result.image, pattern)


def test_warp_quad_identity(pattern):
    h, w = pattern.shape[:2]
    quad = np.array([[0, 0], [w, 0], [w, h], [0, h]], float)
    out = warp_quad(pattern, quad, (w, h))
    assert np.abs(out.astype(int) - pattern).mean() < 1


def test_resolve():
    assert resolve("v0_manual") is v0_manual
    with pytest.raises(KeyError):
        resolve("nope")


def test_v1_methods_run_the_pipeline(pattern):
    from tests.scenes import QUAD, scene

    photo = scene(pattern, wall=(200, 200, 200))
    label = Label("s", "photo.jpg", None, QUAD, (30.0, 40.0), "paper")
    sample = Sample(folder=None, label=label)  # type: ignore[arg-type]
    manual = resolve("v1_manual")(sample, photo)
    assert manual.corners.tolist() == QUAD.tolist()
    auto = resolve("v1_auto")(sample, photo)
    assert np.linalg.norm(auto.corners - QUAD, axis=1).max() < 4
    # The typed size sets the shape: 40 wide, 30 high.
    assert auto.image.shape[1] / auto.image.shape[0] == pytest.approx(4 / 3, rel=0.01)
