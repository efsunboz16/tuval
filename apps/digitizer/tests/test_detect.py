import cv2
import numpy as np
import pytest

from pipeline.detect import detect, side_samples
from pipeline.params import load_params
from tests.scenes import PHOTO_SIZE, QUAD, flat_work, scene

S1 = load_params("1.0.0")["S1"]


def corner_error(found: np.ndarray, truth: np.ndarray) -> float:
    return float(np.linalg.norm(found - truth, axis=1).max())


def test_finds_a_work_on_a_wall(pattern):
    found = detect(scene(pattern, noise=2), S1)
    assert found.method in {"contour", "lines"}
    assert corner_error(found.corners, QUAD) < 3
    assert found.confidence > 0.7


def test_finds_a_faint_paper_on_a_light_wall():
    # Cream paper on an off-white wall: little contrast in lightness, a little in colour.
    work = flat_work((236, 226, 200))
    work[60:160, 60:240] = (90, 80, 70)
    found = detect(scene(work, wall=(226, 228, 230), gradient=(0.3, -0.2), noise=1.5), S1)
    assert corner_error(found.corners, QUAD) < 4


def test_prefers_the_works_edge_to_strokes_inside_it(pattern):
    work = pattern.copy()
    work[40:260, 50:350] = (30, 30, 30)  # a strong dark rectangle inside the work
    work[45:255, 55:345] = pattern[45:255, 55:345]
    found = detect(scene(work), S1)
    assert corner_error(found.corners, QUAD) < 3


def test_falls_back_to_the_frame_on_a_blank_photo():
    blank = np.full((PHOTO_SIZE[1], PHOTO_SIZE[0], 3), 200, np.uint8)
    found = detect(blank, S1)
    assert found.method == "none"
    assert found.confidence == 0.0
    assert found.corners.tolist() == [[0, 0], [800, 0], [800, 600], [0, 600]]


@pytest.mark.parametrize("refine", [True, False])
def test_refinement_is_optional(pattern, refine):
    found = detect(scene(pattern), {**S1, "refine": refine})
    assert corner_error(found.corners, QUAD) < 4


def test_side_samples_skip_the_corners():
    points = side_samples(np.array([0.0, 0.0]), np.array([100.0, 0.0]))
    assert points[0, 0] == pytest.approx(3.0)
    assert points[-1, 0] == pytest.approx(97.0)


def test_steps_inside_a_frame_when_asked(pattern):
    # A dark frame with an even band round the work: the frame's outside is the strongest quad.
    framed = np.full((300, 400, 3), 60, np.uint8)
    framed[30:270, 40:360] = cv2.resize(pattern, (320, 240))
    photo = scene(framed, wall=(230, 230, 228))
    outside = detect(photo, S1, "canvas")
    assert corner_error(outside.corners, QUAD) < 4  # off by default: the frame's edge
    inside = detect(photo, {**S1, "insideFrameSurfaces": ["canvas"]}, "canvas")
    assert inside.method.endswith("+inside")
    src = np.array([[0, 0], [400, 0], [400, 300], [0, 300]], np.float32)
    matrix = cv2.getPerspectiveTransform(src, QUAD.astype(np.float32))
    work = np.array([[[40, 30], [360, 30], [360, 270], [40, 270]]], np.float32)
    inner = cv2.perspectiveTransform(work, matrix)[0]
    assert corner_error(inside.corners, inner) < 4
    # Paper is never stepped into: a margin is part of the work.
    paper = detect(photo, {**S1, "insideFrameSurfaces": ["canvas"]}, "paper")
    assert corner_error(paper.corners, QUAD) < 4


S1_11 = load_params("1.1.0")["S1"]


def inner_quad(board: tuple[int, int], box: tuple[int, int, int, int]) -> np.ndarray:
    """Where `box` (x0, y0, x1, y1) of a `board`-sized work lands in the photo (at QUAD)."""
    bw, bh = board
    src = np.array([[0, 0], [bw, 0], [bw, bh], [0, bh]], np.float32)
    matrix = cv2.getPerspectiveTransform(src, QUAD.astype(np.float32))
    x0, y0, x1, y1 = box
    corners = np.array([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]], np.float32)
    return cv2.perspectiveTransform(corners, matrix)[0]


def test_finds_the_work_on_a_plain_backdrop(pattern):
    # A canvas on a white board (margins uneven, light falling off), the board on a dark
    # desk: the board's edge is the strongest quad, the canvas is the work.
    board = np.full((300, 400, 3), 238, np.uint8)
    board[18:262, 70:330] = cv2.resize(pattern, (260, 244))
    photo = scene(board, wall=(45, 48, 55), gradient=(0.25, 0.15), noise=1.5)
    assert corner_error(detect(photo, S1).corners, QUAD) < 4  # 1.0.0: the board
    found = detect(photo, S1_11)
    assert found.method.endswith("+plain")
    assert corner_error(found.corners, inner_quad((400, 300), (70, 18, 330, 262))) < 4
    # The board's quad comes along: on paper that is the sheet, margin included.
    assert found.outer is not None and corner_error(found.outer, QUAD) < 4


def test_keeps_the_paper_round_a_loose_drawing():
    # Strokes loose on their paper are not a quad: the paper's edge stays the work's edge.
    paper = np.full((300, 400, 3), 240, np.uint8)
    cv2.circle(paper, (200, 150), 90, (40, 40, 40), 6)
    cv2.line(paper, (90, 240), (320, 70), (60, 30, 20), 5)
    found = detect(scene(paper, wall=(70, 75, 80), noise=1.5), S1_11)
    assert not found.method.endswith("+plain")
    assert corner_error(found.corners, QUAD) < 4


def test_a_work_without_a_plain_band_is_unchanged(pattern):
    found = detect(scene(pattern, noise=2), S1_11)
    assert not found.method.endswith("+plain")
    assert corner_error(found.corners, QUAD) < 3


S1_12 = load_params("1.2.0")["S1"]


def test_the_phones_suggestion_picks_which_work(pattern):
    # Two works side by side: on its own the pipeline takes one of them.
    photo = np.full((600, 800, 3), (228, 226, 220), np.uint8)
    photo[100:500, 40:380] = cv2.resize(pattern, (340, 400))
    photo[140:460, 430:760] = cv2.resize(pattern[::-1], (330, 320))
    left = np.array([[40, 100], [380, 100], [380, 500], [40, 500]], dtype=np.float64)
    right = np.array([[430, 140], [760, 140], [760, 460], [430, 460]], dtype=np.float64)
    alone = detect(photo, S1_12).corners
    chosen, other = (left, right) if corner_error(alone, left) < 4 else (right, left)
    assert corner_error(alone, chosen) < 4
    # The camera framed the other one, a little off as a preview frame is.
    found = detect(photo, S1_12, suggestion=other + np.array([6.0, -5.0]))
    assert found.method.endswith("+suggested")
    assert corner_error(found.corners, other) < 4
    # Only a candidate traced about as well as the winner is helped: asking for a better
    # traced one than the winner (both are fully traced here) leaves the winner.
    strict = {**S1_12, "suggestKeepOutline": 1.01}
    kept = detect(photo, strict, suggestion=other + np.array([6.0, -5.0]))
    assert not kept.method.endswith("+suggested")
    assert corner_error(kept.corners, chosen) < 4


S1_16 = load_params("1.6.0")["S1"]


def two_works(pattern: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    photo = np.full((600, 800, 3), (228, 226, 220), np.uint8)
    photo[100:500, 40:380] = cv2.resize(pattern, (340, 400))
    photo[140:460, 430:760] = cv2.resize(pattern[::-1], (330, 320))
    left = np.array([[40, 100], [380, 100], [380, 500], [40, 500]], dtype=np.float64)
    right = np.array([[430, 140], [760, 140], [760, 460], [430, 460]], dtype=np.float64)
    return photo, left, right


def test_a_result_far_from_the_suggestion_is_not_certain(pattern):
    # The camera framed the other work and the pipeline kept its own (ROADMAP 12.3a): one
    # of the two is wrong, so the corners are not reported as certain.
    photo, left, right = two_works(pattern)
    params = {**S1_16, "suggestKeepOutline": 1.01}  # the suggestion cannot win here
    alone = detect(photo, params)
    chosen, other = (left, right) if corner_error(alone.corners, left) < 4 else (right, left)
    assert alone.suggestion_overlap is None
    assert alone.confidence > 0.7
    found = detect(photo, params, suggestion=other + np.array([6.0, -5.0]))
    assert corner_error(found.corners, chosen) < 4  # the result itself stands
    assert found.suggestion_overlap is not None and found.suggestion_overlap < 0.1
    assert found.confidence == S1_16["suggestDisagreeConfidence"]
    # 1.5.0 said nothing of it.
    before = detect(
        photo,
        {**load_params("1.5.0")["S1"], "suggestKeepOutline": 1.01},
        suggestion=other + np.array([6.0, -5.0]),
    )
    assert before.confidence > 0.7 and before.suggestion_overlap is None


def test_a_result_that_agrees_with_the_suggestion_keeps_its_confidence(pattern):
    found = detect(scene(pattern, noise=2), S1_16, suggestion=QUAD + 6.0)
    assert corner_error(found.corners, QUAD) < 3
    assert found.suggestion_overlap is not None and found.suggestion_overlap > 0.9
    assert found.confidence > 0.7


def test_a_good_suggestion_keeps_the_work(pattern):
    found = detect(scene(pattern, noise=2), S1_12, suggestion=QUAD + 6.0)
    assert corner_error(found.corners, QUAD) < 3


def test_an_implausible_suggestion_is_left_out(pattern):
    # A sliver along the top: not a work's quad, so the pipeline's own detection stands.
    sliver = np.array([[10, 10], [790, 10], [790, 20], [10, 20]], dtype=np.float64)
    found = detect(scene(pattern, noise=2), S1_12, suggestion=sliver)
    assert found.method != "suggested"
    assert corner_error(found.corners, QUAD) < 3


def wood_table(photo: np.ndarray) -> np.ndarray:
    """The photo's wall turned into a grained table: thin dark lines on light wood, near
    parallel to the work's top and bottom, running the whole width (as in the phone
    tests, 9.6a). The wood is the same on both sides of each line."""
    out = photo.copy()
    h, w = out.shape[:2]
    mask = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(mask, np.round(QUAD).astype(np.int32), 1)
    y = np.arange(h)[:, None].repeat(w, axis=1) + np.arange(w)[None, :] * 0.07
    line = (y % 14) < 2
    wood = np.where(line[..., None], (150, 118, 84), (214, 190, 156)).astype(np.uint8)
    out[mask == 0] = wood[mask == 0]
    return out


def test_side_evidence_prefers_the_work_to_grain_lines(pattern):
    from pipeline.detect import _lab, edge_map, side_evidence

    photo = wood_table(scene(pattern))
    edges = cv2.dilate(edge_map(photo, S1_12), np.ones((3, 3), np.uint8))
    lab = _lab(photo)
    # A band of grain below the work: its top and bottom are grain lines running on.
    grain_band = np.array([[160, 470], [600, 500], [600, 560], [160, 530]], dtype=np.float64)
    assert side_evidence(QUAD, edges, lab, S1_12) > 2 * side_evidence(grain_band, edges, lab, S1_12)


def test_finds_a_work_on_a_grained_table(pattern):
    # A dark cover on light wood, as in the phone tests. Before 1.2.0 the grain lines
    # filled the line groups and the quad took grain for the work's top and bottom.
    photo = wood_table(scene((pattern * 0.55).astype(np.uint8), noise=2))
    before = detect(photo, S1_11)
    assert corner_error(before.corners, QUAD) > 10
    found = detect(photo, S1_12)
    assert corner_error(found.corners, QUAD) < 4


def test_falls_back_to_the_phones_suggestion_when_nothing_is_found(pattern):
    # Nothing can pass an impossible score: without a suggestion, the whole frame.
    photo = scene(pattern, noise=2)
    strict = {**S1_12, "minScore": 2.0}
    assert detect(photo, strict).method == "none"
    found = detect(photo, strict, suggestion=QUAD + np.array([8.0, -6.0]))
    assert found.method == "suggested"
    assert corner_error(found.corners, QUAD) < 4
    assert found.confidence > 0.5
