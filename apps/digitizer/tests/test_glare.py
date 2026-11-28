"""S5: glare taken from a burst's other frames (ROADMAP 9.6b)."""

import cv2
import numpy as np
import pytest

from pipeline import Hints, digitize, process
from pipeline.geometry import warp_quad
from pipeline.glare import remove_glare
from pipeline.params import load_params
from pipeline.quality import glare_blobs
from tests.images import jpeg_bytes
from tests.scenes import QUAD, scene

P = load_params("1.3.0")
S5 = P["S5"]
WORK_SIZE = (430, 320)
# The phone moved a little between frames: the work sits elsewhere in each.
MOVES = [np.zeros(2), np.array([-38.0, 6.0]), np.array([34.0, -5.0])]


@pytest.fixture
def painting(pattern) -> np.ndarray:
    """A work with enough small detail to match frames on (blobs of colour)."""
    rng = np.random.default_rng(3)
    work = cv2.resize(pattern, (600, 450))
    for _ in range(260):
        centre = (int(rng.integers(0, 600)), int(rng.integers(0, 450)))
        colour = tuple(int(c) for c in rng.integers(20, 230, 3))
        cv2.circle(work, centre, int(rng.integers(3, 14)), colour, -1)
    return work


def highlight(work: np.ndarray, centre: tuple[float, float], radius: float) -> np.ndarray:
    """`work` with a blown reflection on it (white, fading out)."""
    h, w = work.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d2 = ((xx - centre[0]) ** 2 + (yy - centre[1]) ** 2) / radius**2
    glow = 2.2 * np.exp(-d2)[..., None] * 255
    return np.clip(work.astype(np.float32) + glow, 0, 255).astype(np.uint8)


def burst(painting: np.ndarray, glare: bool = True) -> list[np.ndarray]:
    """Three photos; the reflection moves across the work with the phone."""
    frames = []
    for seed, move in enumerate(MOVES):
        # On the work the reflection moves the other way from the work in the picture.
        work = highlight(painting, (300 - 2 * move[0], 200), 30) if glare else painting
        frames.append(scene(work, quad=QUAD + move, noise=1.5, seed=seed))
    return frames


def test_glare_is_taken_from_the_other_frames(painting):
    frames = burst(painting)
    clean = warp_quad(burst(painting, glare=False)[0], QUAD, WORK_SIZE)
    work = warp_quad(frames[0], QUAD, WORK_SIZE)
    before, _ = glare_blobs(work, 0.0005)
    out, record = remove_glare(work, frames[1:], S5)
    after, _ = glare_blobs(out, 0.0005)
    assert record["used"] == 3 and record["dropped"] == []
    assert before > 1 and after < 0.1 * before
    # Where the glare was, the result is near the work itself; elsewhere it is untouched.
    spot = work.min(axis=2) >= 235
    gap_before = np.abs(work.astype(int) - clean.astype(int))[spot].mean()
    gap_after = np.abs(out.astype(int) - clean.astype(int))[spot].mean()
    assert gap_after < 0.25 * gap_before
    # The reflection's faint tail reaches about twice its blown core; past it, and off
    # the outermost pixels (where the wall bleeds in), nothing changes.
    far = cv2.dilate(spot.astype(np.uint8), np.ones((181, 181), np.uint8)) == 0
    far[:4], far[-4:], far[:, :4], far[:, -4:] = False, False, False, False
    assert np.abs(out.astype(int) - work.astype(int))[far].max() <= 2


def test_a_frame_that_does_not_match_is_left_out(painting):
    frames = burst(painting)
    work = warp_quad(frames[0], QUAD, WORK_SIZE)
    noise = np.random.default_rng(1).integers(0, 255, frames[0].shape, dtype=np.uint8)
    out, record = remove_glare(work, [noise], S5)
    assert record["used"] == 1
    assert record["dropped"][0]["frame"] == 1
    assert np.array_equal(out, work)


def test_a_single_photo_goes_through_as_before(painting):
    photo = burst(painting)[0]
    hints = Hints(corners=QUAD, surface="glass")
    alone = process(photo, hints, 4096, P)
    with_none = process(photo, hints, 4096, P, others=[])
    assert np.array_equal(alone.image, with_none.image)
    assert "S5" not in alone.params


def test_digitize_uses_every_frame(painting):
    frames = [jpeg_bytes(f) for f in burst(painting)]
    result = digitize(frames, Hints(corners=QUAD, surface="glass"), 4096)
    assert result.params["framesUsed"] == 3
    assert "S5" in result.timings_ms


def test_geometry_only_skips_the_glare_stage(painting):
    frames = [jpeg_bytes(f) for f in burst(painting)]
    result = digitize(frames, Hints(corners=QUAD, enhance=False), 4096)
    assert result.params["framesUsed"] == 1
    assert "S5" not in result.timings_ms
