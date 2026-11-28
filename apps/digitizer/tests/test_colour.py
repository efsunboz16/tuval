import numpy as np
import pytest

from pipeline.colour import (
    balance,
    cast_coords,
    gains_for_cast,
    paper_reference,
    project_on_line,
    surround_reference,
)
from pipeline.geometry import output_size, warp_quad
from pipeline.light import sample_surround
from pipeline.params import load_params
from pipeline.srgb import LUMA, to_linear
from tests.scenes import QUAD, scene

PARAMS = load_params("1.0.0")
S4, SURROUND = PARAMS["S4"], PARAMS["surround"]
LAMP = (1.25, 1.0, 0.62)
# A white wall exposed so the lamp's red stays below clipping (clipped pixels are unusable).
WHITE_WALL = (200, 200, 200)
SHADE = (0.86, 1.0, 1.18)


def colourful_work() -> np.ndarray:
    """A warm painting with no neutral areas: browns, ochre, green."""
    work = np.zeros((220, 300, 3), np.uint8)
    work[:, :100] = (120, 70, 40)
    work[:, 100:200] = (200, 150, 60)
    work[:, 200:] = (70, 110, 60)
    return work


def prepared(photo):
    size = output_size(QUAD, 4096)
    return to_linear(warp_quad(photo, QUAD, size)), sample_surround(photo, QUAD, size, SURROUND)


def test_cast_coordinates():
    assert cast_coords(np.array([0.5, 0.5, 0.5])) == pytest.approx([0, 0])
    a, b = cast_coords(np.array(LAMP))
    assert a > 0 > b


def test_projection_keeps_light_and_drops_tint():
    lamp = cast_coords(np.array(LAMP))
    _, distance = project_on_line(lamp, S4)
    assert distance < 0.08
    green = cast_coords(np.array([0.8, 1.0, 0.8]))  # green paint: off the line
    assert project_on_line(green, S4)[1] > 0.2
    assert gains_for_cast(np.array([0.0, 0.0])) == pytest.approx([1, 1, 1])


def test_a_white_wall_under_a_lamp_gives_the_lamps_cast():
    _, surround = prepared(scene(colourful_work(), wall=WHITE_WALL, cast=LAMP))
    cast, notes = surround_reference(surround, S4)
    assert notes["surround"] == "used"
    assert cast == pytest.approx(cast_coords(np.array(LAMP)), abs=0.08)


@pytest.mark.parametrize(
    ("wall", "reason"),
    [((120, 190, 110), "coloured"), ((60, 90, 170), "coloured")],
)
def test_a_coloured_wall_is_not_taken_for_white(wall, reason):
    _, surround = prepared(scene(colourful_work(), wall=wall))
    cast, notes = surround_reference(surround, S4)
    assert cast is None
    assert notes["surround"] == reason


def test_a_patterned_surround_is_not_used():
    photo = scene(colourful_work(), wall=WHITE_WALL, cast=LAMP)
    rows = np.arange(photo.shape[0])
    photo[(rows // 24) % 2 == 0] = (150, 90, 40)  # broad wood grain
    _, surround = prepared(photo)
    cast, notes = surround_reference(surround, S4)
    assert cast is None
    assert notes["surround"] in {"busy", "mixed"}


def test_balance_moves_a_lamp_lit_work_toward_its_colours():
    work, surround = prepared(scene(colourful_work(), wall=WHITE_WALL, cast=LAMP))
    truth, _ = prepared(scene(colourful_work(), wall=WHITE_WALL))
    out, notes = balance(work, S4, False, surround)
    assert notes["method"] == "surround"
    assert np.abs(out - truth).mean() < np.abs(work - truth).mean()


def test_balance_keeps_luminance_of_grey():
    work, surround = prepared(scene(colourful_work(), wall=WHITE_WALL, cast=SHADE))
    _, notes = balance(work, S4, False, surround)
    gains = np.array(notes["gains"])
    assert float(gains @ LUMA) == pytest.approx(1.0, abs=1e-3)


def test_paper_margin_is_found():
    work = np.full((220, 300, 3), (238, 232, 220), np.uint8)
    work[30:190, 30:270] = colourful_work()[:160, :240]
    paper, sides = paper_reference(to_linear(work), S4)
    assert sides == 4
    assert paper is not None


def test_without_a_reference_the_colours_stay(pattern):
    # A coloured wall and no paper edge: grey world is off by default, nothing changes.
    work, surround = prepared(scene(colourful_work(), wall=(120, 190, 110), cast=LAMP))
    out, notes = balance(work, S4, False, surround)
    assert notes["applied"] is False
    assert out is work


def test_an_expected_card_that_was_not_found_is_noted():
    work, surround = prepared(scene(colourful_work(), wall=WHITE_WALL))
    _, notes = balance(work, S4, True, surround)
    assert notes["calibrationCard"] == "expected, not found"


def test_can_be_switched_off():
    work, surround = prepared(scene(colourful_work(), cast=LAMP))
    out, notes = balance(work, {**S4, "enabled": False}, False, surround)
    assert notes == {"applied": False, "reason": "off"}
    assert out is work
