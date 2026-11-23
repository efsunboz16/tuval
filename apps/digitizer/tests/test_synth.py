import numpy as np
import pytest

from eval import synth
from eval.dataset import Label, Sample
from eval.methods import v0_manual
from eval.metrics import delta_e_2000, ssim


def neutral(**changes) -> synth.Conditions:
    base = dict(
        background="wall", pitch=0.0, yaw=0.0, roll=0.0, coverage=0.7,
        light_gradient=(0.0, 0.0), vignette=0.0, cast="daylight", cast_strength=0.0,
        exposure=1.0, noise_sigma=0.0, blur_sigma=0.0, glare=False, jpeg_quality=95,
    )  # fmt: skip
    return synth.Conditions(**{**base, **changes})


def test_linear_round_trip():
    values = np.arange(256, dtype=np.uint8).reshape(16, 16, 1).repeat(3, axis=2)
    assert np.array_equal(synth.linear_to_srgb(synth.srgb_to_linear(values)), values)


def test_render_is_deterministic(pattern):
    cond = neutral(pitch=10, yaw=-8, roll=3)
    a, qa, _ = synth.render(pattern, (30.0, 40.0), cond, np.random.default_rng(5))
    b, qb, _ = synth.render(pattern, (30.0, 40.0), cond, np.random.default_rng(5))
    assert np.array_equal(a, b)
    assert np.allclose(qa, qb)


@pytest.mark.parametrize("seed", range(5))
def test_corners_stay_in_frame_and_match_coverage(pattern, seed):
    rng = np.random.default_rng(seed)
    cond = synth.draw_conditions(rng, "paper")
    photo, quad, used = synth.render(pattern, (30.0, 40.0), cond, rng)
    h, w = photo.shape[:2]
    margin = synth.FRAME_MARGIN * min(w, h) - 1e-6
    assert quad[:, 0].min() >= margin and quad[:, 0].max() <= w - margin
    assert quad[:, 1].min() >= margin and quad[:, 1].max() <= h - margin
    span = max(np.ptp(quad[:, 0]), np.ptp(quad[:, 1])) / max(w, h)
    assert used.coverage <= cond.coverage
    assert span == pytest.approx(used.coverage, abs=0.01)


def test_perfect_corners_recover_a_clean_photo(pattern):
    """The truth is exact: with neutral light, perspective alone gets the work back."""
    cond = neutral(pitch=12, yaw=10, roll=2)
    photo, quad, _ = synth.render(pattern, (30.0, 40.0), cond, np.random.default_rng(1))
    label = Label("s", "photo.jpg", None, quad, (30.0, 40.0), "paper")
    result = v0_manual(Sample(folder=None, label=label), photo)  # type: ignore[arg-type]
    assert ssim(result.image, pattern) > 0.85
    assert delta_e_2000(result.image, pattern)[0] < 2.5


def test_lamp_cast_is_measurable(pattern):
    cond = neutral(cast="lamp", cast_strength=1.0)
    photo, quad, _ = synth.render(pattern, (30.0, 40.0), cond, np.random.default_rng(1))
    label = Label("s", "photo.jpg", None, quad, (30.0, 40.0), "paper")
    result = v0_manual(Sample(folder=None, label=label), photo)  # type: ignore[arg-type]
    assert delta_e_2000(result.image, pattern)[0] > 5


def test_glare_only_on_glass(pattern):
    rng = np.random.default_rng(3)
    assert synth.draw_conditions(rng, "glass").glare
    assert not synth.draw_conditions(rng, "paper").glare


def test_panorama_at_a_steep_angle_still_fits():
    wide = np.full((100, 800, 3), 128, np.uint8)
    cond = neutral(yaw=18, roll=6, coverage=0.88)
    photo, quad, used = synth.render(wide, (10.0, 80.0), cond, np.random.default_rng(0))
    h, w = photo.shape[:2]
    assert quad[:, 0].min() >= 0 and quad[:, 0].max() <= w
    assert quad[:, 1].min() >= 0 and quad[:, 1].max() <= h
    assert used.coverage <= cond.coverage


def test_v2_breaks_the_pipelines_assumptions(pattern):
    seen: dict[str, set] = {"wall": set(), "pattern": set(), "special": set(), "mat": set()}
    for seed in range(40):
        rng = np.random.default_rng(seed)
        cond = synth.draw_v2(rng, synth.draw_conditions(np.random.default_rng(seed), "paper"))
        seen["wall"].add(cond.wall_rgb is not None)
        seen["pattern"].add(cond.pattern)
        seen["special"].add(cond.special_cast)
        seen["mat"].add(cond.mat is not None)
        if cond.background == "table":
            assert cond.pattern in {"tiles", "cloth"}
    assert seen["special"] == {None, "fluorescent", "mixed"}
    assert seen["mat"] == {True, False}


@pytest.mark.parametrize(
    "changes",
    [
        {"wall_rgb": (64, 84, 120)},
        {"background": "table", "pattern": "tiles"},
        {"mat": (0.1, (244, 242, 236))},
        {"spotlight": (0.3, 0.4, 0.2, 1.2)},
        {"special_cast": "mixed"},
        {"special_cast": "fluorescent", "cast_strength": 1.0},
    ],
)
def test_v2_conditions_render(pattern, changes):
    plain, quad, _ = synth.render(pattern, (30.0, 40.0), neutral(), np.random.default_rng(3))
    photo, quad2, cond = synth.render(
        pattern, (30.0, 40.0), neutral(**changes), np.random.default_rng(3)
    )
    assert photo.shape == plain.shape
    assert np.allclose(quad, quad2)  # the work is where it was; only its surroundings change
    assert not np.array_equal(photo, plain)
    assert set(cond.to_json()) > set(neutral().to_json())
