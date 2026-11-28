"""The calibration card (ROADMAP 9.6c): finding it, reading it, correcting by it."""

import warnings

import numpy as np
import pytest

from eval.print_card import SVG_PATH
from pipeline import Hints, process
from pipeline.card import (
    CARD_MM,
    CHECKER_GREYS,
    CHECKER_LINEAR,
    Card,
    card_svg,
    find_card,
    find_checker,
    find_grey_card,
    render_card,
    render_checker,
    share_inside,
)
from pipeline.colour import balance, card_matrix, cast_coords
from pipeline.detect import overlap
from pipeline.params import load_params
from pipeline.srgb import LUMA, to_linear, to_srgb
from tests.scenes import scene

PARAMS = load_params("1.4.0")
CARD, S4 = PARAMS["card"], PARAMS["S4"]
LAMP = (1.25, 1.0, 0.62)
SIZE = (1600, 1200)
WORK_QUAD = np.array([[200.0, 160.0], [1000.0, 200.0], [980.0, 860.0], [180.0, 820.0]])
# Beside the work, on the right, a little turned.
CARD_QUAD = np.array([[1120.0, 640.0], [1480.0, 660.0], [1470.0, 900.0], [1110.0, 880.0]])
CHECKER_QUAD = np.array([[1080.0, 560.0], [1560.0, 580.0], [1550.0, 900.0], [1070.0, 890.0]])


def painting() -> np.ndarray:
    """Browns, ochre, green and a sky blue: no neutral areas."""
    work = np.zeros((330, 400, 3), np.uint8)
    work[:, :100] = (120, 70, 40)
    work[:, 100:200] = (200, 150, 60)
    work[:, 200:300] = (70, 110, 60)
    work[:, 300:] = (110, 160, 210)
    return work


def photo_with(thing: np.ndarray | None, at: np.ndarray, cast=LAMP, wall=(200, 200, 200)):
    beside = None if thing is None else (thing, at)
    return scene(painting(), WORK_QUAD, SIZE, wall=wall, cast=cast, noise=1.0, beside=beside)


def test_the_served_card_is_the_layout_the_detector_reads():
    # Regenerate with `uv run python -m eval.print_card`.
    assert SVG_PATH.read_text(encoding="utf-8") == card_svg()
    assert f'width="{CARD_MM[0]:g}mm"' in card_svg()


def test_checker_colours_are_colour_sciences():
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        import colour

    chart = colour.CCS_COLOURCHECKERS["ColorChecker24 - After November 2014"]
    xyz = colour.xyY_to_XYZ(np.array(list(chart.data.values())))
    rgb = colour.XYZ_to_RGB(
        xyz,
        colour.RGB_COLOURSPACES["sRGB"],
        illuminant=chart.illuminant,
        chromatic_adaptation_transform="Bradford",
        apply_cctf_encoding=False,
    )
    np.testing.assert_allclose(CHECKER_LINEAR, np.maximum(rgb, 0), atol=1e-4)


def test_finds_the_printable_card_and_reads_its_greys():
    found = find_grey_card(photo_with(render_card(4), CARD_QUAD), CARD)
    assert found is not None and found.kind == "grey"
    assert found.notes["markers"] == 4
    assert np.abs(found.quad - CARD_QUAD).max() < 3
    assert found.usable[1:].all()  # every printed grey; the paper may clip
    # Under the lamp every grey reads with the lamp's cast.
    casts = cast_coords(found.measured[found.usable])
    expected = cast_coords(np.array(LAMP))
    assert np.abs(casts - expected).max() < 0.03


def test_two_markers_are_enough():
    card = render_card(4)
    card[: card.shape[0] // 2, card.shape[1] // 2 :] = 255  # the top right marker is gone
    card[card.shape[0] // 2 :, : card.shape[1] // 4] = 255  # and the bottom left
    found = find_grey_card(photo_with(card, CARD_QUAD), CARD)
    assert found is not None and found.notes["markers"] == 2


def test_finds_a_colorchecker_in_reading_order():
    found = find_checker(photo_with(render_checker(1.2), CHECKER_QUAD, cast=(1, 1, 1)), CARD)
    assert found is not None and found.kind == "checker"
    assert overlap(found.quad, CHECKER_QUAD, SIZE) > 0.6
    assert found.usable.sum() >= 22
    use = found.usable
    # Patch by patch as the chart reads: the measured colours follow the chart's.
    correlation = np.corrcoef(found.measured[use].ravel(), CHECKER_LINEAR[use].ravel())[0, 1]
    assert correlation > 0.98


def test_squares_in_other_colours_are_not_a_colorchecker():
    # A grid of squares (a tiled floor, a painting) that mcc may take for a chart.
    chart = render_checker(1.2)
    shuffled = CHECKER_LINEAR[np.random.default_rng(3).permutation(24)]
    with_other_colours = chart.copy()
    step, border, size = 47 * 1.2, 10 * 1.2, round(40 * 1.2)
    for index, colour in enumerate(to_srgb(shuffled.astype(np.float32))):
        row, col = divmod(index, 6)
        a, b = round(border + col * step), round(border + row * step)
        with_other_colours[b : b + size, a : a + size] = colour
    photo = photo_with(with_other_colours, CHECKER_QUAD, cast=(1, 1, 1))
    assert find_checker(photo, CARD) is None


def test_no_card_in_a_plain_photo(pattern):
    assert find_card(photo_with(None, CARD_QUAD), CARD) is None
    assert find_card(scene(pattern, WORK_QUAD, SIZE), CARD) is None
    assert find_card(photo_with(render_card(4), CARD_QUAD), {**CARD, "enabled": False}) is None


def test_how_much_of_a_card_is_inside_the_work():
    assert share_inside(CARD_QUAD, WORK_QUAD) == 0
    assert share_inside(CARD_QUAD, CARD_QUAD) == pytest.approx(1)


def grey_card(measured: np.ndarray) -> Card:
    return Card("grey", CARD_QUAD, measured, np.ones(len(measured), bool))


def test_grey_card_gains_take_the_cast_off_and_keep_luminance():
    greys = np.array([[0.8, 0.8, 0.8], [0.5, 0.5, 0.5], [0.2, 0.2, 0.2], [0.05, 0.05, 0.05]])
    matrix, notes = card_matrix(grey_card(greys * LAMP), S4)
    assert matrix is not None and notes["fit"] == "gains"
    corrected = greys * LAMP @ matrix.T
    assert np.abs(cast_coords(corrected)).max() < 1e-6
    assert corrected[1] @ LUMA == pytest.approx((greys[1] * LAMP) @ LUMA, rel=1e-6)


def test_one_odd_grey_is_left_out():
    greys = np.array([[0.8, 0.8, 0.8], [0.5, 0.5, 0.5], [0.2, 0.2, 0.2], [0.05, 0.05, 0.05]])
    greys[1] *= (1.0, 1.0, 1.25)  # a fleck of blue on one patch
    matrix, notes = card_matrix(grey_card(greys * LAMP), S4)
    assert matrix is not None and notes["outliers"] == 1
    assert np.abs(cast_coords((greys[[0, 2, 3]] * LAMP) @ matrix.T)).max() < 1e-6


def test_greys_that_disagree_are_not_trusted():
    # A printer that mixed its greys from colours: warm, cool, green, magenta.
    tints = np.array([[1.15, 1.0, 0.85], [0.85, 1.0, 1.15], [0.88, 1.0, 0.88], [1.12, 1.0, 1.12]])
    greys = np.array([[0.8] * 3, [0.5] * 3, [0.2] * 3, [0.05] * 3]) * tints
    matrix, notes = card_matrix(grey_card(greys), S4)
    assert matrix is None and notes["reason"] == "not neutral"
    matrix, notes = card_matrix(Card("grey", CARD_QUAD, greys, np.array([1, 1, 0, 0], bool)), S4)
    assert matrix is None and notes["reason"] == "too few patches"


def checker_seen_through(camera: np.ndarray, exposure: float = 0.7) -> Card:
    measured = np.clip(CHECKER_LINEAR @ camera.T * exposure, 0, 1)
    return Card("checker", CHECKER_QUAD, measured, np.ones(24, bool))


def test_checker_fits_a_matrix_when_the_camera_mixes_channels():
    # A camera that bleeds channels into each other, under the lamp.
    crosstalk = np.array([[0.8, 0.15, 0.05], [0.1, 0.8, 0.1], [0.05, 0.15, 0.8]])
    camera = np.diag(LAMP) @ crosstalk
    matrix, notes = card_matrix(checker_seen_through(camera), S4)
    assert matrix is not None and notes["fit"] == "matrix"
    before, after = notes["patchDeltaE"]
    assert after < 1.0 < before
    # Colour, not exposure: the greys keep their luminance.
    grey = checker_seen_through(camera).measured[list(CHECKER_GREYS)].mean(axis=0)
    assert (matrix @ grey) @ LUMA == pytest.approx(grey @ LUMA, rel=1e-6)


def test_checker_keeps_to_gains_when_a_matrix_adds_nothing():
    matrix, notes = card_matrix(checker_seen_through(np.diag(LAMP)), S4)
    assert matrix is not None and notes["fit"] == "gains"
    assert np.allclose(matrix, np.diag(np.diag(matrix)))


def test_balance_uses_the_card_before_anything_else():
    work = to_linear(painting()) * np.array(LAMP, np.float32)
    greys = np.array([[0.8, 0.8, 0.8], [0.5, 0.5, 0.5], [0.2, 0.2, 0.2]]) * LAMP
    out, notes = balance(work, S4, False, None, grey_card(greys))
    assert notes["method"] == "card"
    np.testing.assert_allclose(out, to_linear(painting()) * _grey_scale(), rtol=0.02, atol=2e-3)


def _grey_scale() -> float:
    lamp = np.array(LAMP)
    return float(np.array([0.5, 0.5, 0.5]) * lamp @ LUMA / 0.5)


def test_older_versions_ignore_the_card():
    work = to_linear(painting())
    greys = np.array([[0.8, 0.8, 0.8], [0.5, 0.5, 0.5], [0.2, 0.2, 0.2]]) * LAMP
    _, notes = balance(work, load_params("1.3.0")["S4"], False, None, grey_card(greys))
    assert notes.get("method") != "card"


def test_pipeline_corrects_by_the_card_beside_the_work():
    photo = photo_with(render_card(4), CARD_QUAD)
    result = process(photo, Hints(), 2000, PARAMS)
    assert result.params["card"] == {"kind": "grey", "insideWork": 0.0}
    assert result.params["S4"]["method"] == "card"
    assert result.calibration_card == "used"
    # S1 found the work, not the card.
    assert overlap(result.corners, WORK_QUAD, SIZE) > 0.95
    # The lamp is gone: the green stripe is green again, not olive.
    h, w = result.image.shape[:2]
    stripe = to_linear(result.image[h // 4 : 3 * h // 4, int(w * 0.55) : int(w * 0.7)])
    truth = to_linear(np.array([[(70, 110, 60)]], np.uint8))[0, 0]
    got = np.median(stripe.reshape(-1, 3), axis=0)
    assert np.abs(cast_coords(got) - cast_coords(truth)).max() < 0.05


def test_a_card_on_the_work_is_ignored():
    # The card lies on the painting: it is part of what was photographed, not a reference.
    on_work = np.array([[400.0, 400.0], [760.0, 410.0], [755.0, 650.0], [395.0, 640.0]])
    photo = photo_with(render_card(4), on_work)
    result = process(photo, Hints(corners=WORK_QUAD), 2000, PARAMS)
    assert result.params["card"]["ignored"] == "inside the work"
    assert result.params["S4"].get("method") != "card"
    assert result.calibration_card is None


def test_a_card_is_used_when_the_work_was_not_found():
    # Nothing to find but the card: the corners fall back to the whole frame, which holds
    # the card, and it still tells the light's colour.
    blank = np.full((330, 400, 3), 200, np.uint8)
    photo = scene(blank, WORK_QUAD, SIZE, wall=(200, 200, 200), cast=LAMP, beside=(
        render_card(4), CARD_QUAD))  # fmt: skip
    result = process(photo, Hints(), 2000, PARAMS)
    assert result.params["S1"]["method"] == "none"
    assert result.params["S4"]["method"] == "card"


def test_without_a_card_1_4_0_is_1_3_0():
    photo = photo_with(None, CARD_QUAD)
    new = process(photo, Hints(), 2000, PARAMS)
    old = process(photo, Hints(), 2000, load_params("1.3.0"))
    assert "card" not in new.params
    assert new.calibration_card is None
    np.testing.assert_array_equal(new.image, old.image)
    np.testing.assert_array_equal(new.corners, old.corners)
