import pytest

from eval.label_tool import parse_size


@pytest.mark.parametrize(
    ("text", "size"),
    [("42 x 30", (42.0, 30.0)), ("42x30", (42.0, 30.0)), ("29,7 × 21", (29.7, 21.0)),
     ("42 30", (42.0, 30.0)), ("", None), (None, None)],
)  # fmt: skip
def test_parse_size(text, size):
    assert parse_size(text) == size


@pytest.mark.parametrize("text", ["42", "a x b", "0 x 10"])
def test_parse_size_rejects(text):
    with pytest.raises(ValueError):
        parse_size(text)


def test_sources_per_photo(tmp_path):
    import json

    from eval.label_tool import load_sources

    assert load_sources(tmp_path) == {}
    (tmp_path / "sources.json").write_text(json.dumps({"a.jpg": "Commons, CC BY 4.0"}), "utf-8")
    assert load_sources(tmp_path) == {"a.jpg": "Commons, CC BY 4.0"}
