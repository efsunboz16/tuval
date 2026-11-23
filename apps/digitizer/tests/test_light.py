import numpy as np
import pytest

from pipeline.geometry import output_size, warp_quad
from pipeline.light import design, flatten_light, robust_fit, sample_surround
from pipeline.params import load_params
from pipeline.srgb import luminance, to_linear
from tests.scenes import QUAD, flat_work, scene

PARAMS = load_params("1.0.0")
S3, SURROUND = PARAMS["S3"], PARAMS["surround"]


def run(photo, params=S3, quad=QUAD):
    size = output_size(quad, 4096)
    work = to_linear(warp_quad(photo, quad, size))
    surround = sample_surround(photo, quad, size, SURROUND)
    return work, *flatten_light(work, surround, params)


def spread(linear: np.ndarray) -> float:
    """Light falloff across the work: right edge over left edge, in luminance."""
    y = luminance(linear)
    w = y.shape[1]
    return float(np.median(y[:, -w // 8 :]) / np.median(y[:, : w // 8]))


def test_robust_fit_ignores_outliers():
    rng = np.random.default_rng(0)
    u, v = rng.uniform(0, 1, 500), rng.uniform(0, 1, 500)
    y = 0.3 + 0.2 * u - 0.1 * v
    y[:40] += 2.0  # a picture hook, a light switch
    coef, sigma = robust_fit(design(u, v, 1), y)
    assert design(np.array([0.5]), np.array([0.5]), 1) @ coef == pytest.approx([0.35], abs=1e-3)
    assert sigma < 1e-3


def test_takes_most_of_a_light_gradient_off():
    photo = scene(flat_work((180, 170, 160)), gradient=(0.6, 0.0))
    before, after, notes = run(photo)
    assert notes["applied"] is True
    assert notes["sides"] == 4
    falloff_before, falloff_after = spread(before), spread(after)
    assert falloff_before > 1.3
    # Strength 0.6: the falloff shrinks by about that much (in log terms), not more.
    assert abs(np.log(falloff_after)) == pytest.approx(0.4 * np.log(falloff_before), rel=0.2)


def test_keeps_the_works_brightness():
    photo = scene(flat_work((180, 170, 160)), gradient=(0.6, 0.3))
    before, after, _ = run(photo)
    assert luminance(after).mean() == pytest.approx(luminance(before).mean(), rel=0.03)


def test_leaves_the_work_alone_in_even_light(pattern):
    before, after, notes = run(scene(pattern, noise=1.0))
    assert notes["applied"] is True
    assert np.abs(after - before).max() < 0.02


def test_skips_a_busy_surround():
    photo = scene(flat_work((180, 170, 160)), gradient=(0.6, 0.0))
    rows = np.arange(photo.shape[0])
    photo[(rows // 30) % 2 == 0] //= 3  # broad stripes, as on a tablecloth
    before, after, notes = run(photo)
    assert notes == {**notes, "applied": False, "reason": "busy surround"}
    assert after is before


def test_skips_without_a_surround():
    # The work fills the photo: there is no wall to read the light from.
    photo = flat_work((180, 170, 160), size=(800, 600))
    frame = np.array([[0.0, 0.0], [800.0, 0.0], [800.0, 600.0], [0.0, 600.0]])
    before, after, notes = run(photo, quad=frame)
    assert notes["reason"] == "no surround"
    assert after is before


def test_can_be_switched_off():
    _, _, notes = run(scene(flat_work((180, 170, 160))), {**S3, "enabled": False})
    assert notes == {"applied": False, "reason": "off"}
