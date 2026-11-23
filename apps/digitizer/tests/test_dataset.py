import numpy as np
import pytest

from eval.dataset import Label, load_dataset, order_corners, read_rgb, save_label, write_rgb

TLTRBRBL = np.array([[10, 12], [200, 8], [210, 150], [5, 160]], dtype=float)


@pytest.mark.parametrize("perm", [[0, 1, 2, 3], [2, 0, 3, 1], [3, 2, 1, 0], [1, 3, 0, 2]])
def test_order_corners_any_click_order(perm):
    assert np.allclose(order_corners(TLTRBRBL[perm]), TLTRBRBL)


def test_label_round_trip(tmp_path, pattern):
    label = Label(
        id="s1",
        photo="photo.jpg",
        reference="reference.png",
        corners=TLTRBRBL,
        physical_size=(42.0, 30.0),
        surface="canvas",
        conditions={"light": "window"},
        source="test",
    )
    folder = tmp_path / "s1"
    save_label(folder, label)
    write_rgb(folder / "photo.jpg", pattern)
    write_rgb(folder / "reference.png", pattern)

    [sample] = list(load_dataset(tmp_path))
    assert sample.label.id == "s1"
    assert sample.label.physical_size == (42.0, 30.0)
    assert sample.label.surface == "canvas"
    assert np.allclose(sample.label.corners, TLTRBRBL)
    assert np.array_equal(sample.reference(), pattern)  # PNG is lossless
    assert sample.photo().shape == pattern.shape


def test_label_rejects_bad_input():
    with pytest.raises(ValueError):
        Label.from_json({"id": "x", "corners": [[0, 0], [1, 1]]})
    with pytest.raises(ValueError):
        Label.from_json({"id": "x", "corners": TLTRBRBL.tolist(), "surface": "marble"})


def test_read_rgb_keeps_channel_order(tmp_path):
    red = np.zeros((4, 4, 3), np.uint8)
    red[..., 0] = 255
    write_rgb(tmp_path / "r.png", red)
    assert read_rgb(tmp_path / "r.png")[0, 0].tolist() == [255, 0, 0]


def test_splits_keep_a_works_photos_together(tmp_path, pattern):
    from eval.dataset import split_of, work_key

    assert work_key("aic-100829-1") == "aic-100829"
    assert work_key("real-photo") == "real-photo"
    assert work_key("commons-001") == "commons-001"
    assert split_of("aic-100829-0") == split_of("aic-100829-1")
    assert {split_of(f"w{i}-0") for i in range(20)} == {"a", "b"}

    for sample_id in ("w1-0", "w1-1", "w2-0", "w3-0"):
        save_label(tmp_path / sample_id, Label(sample_id, "photo.jpg", None,
                                               np.zeros((4, 2)), None, "paper"))  # fmt: skip
    a = [s.label.id for s in load_dataset(tmp_path, "a")]
    b = [s.label.id for s in load_dataset(tmp_path, "b")]
    assert sorted(a + b) == ["w1-0", "w1-1", "w2-0", "w3-0"]
    assert ("w1-0" in a) == ("w1-1" in a)
