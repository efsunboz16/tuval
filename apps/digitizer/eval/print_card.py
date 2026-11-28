"""Writes the printable calibration card the web serves (ROADMAP 9.6c).

    uv run python -m eval.print_card

The layout is pipeline/card.py's; tests/test_card.py fails when the served file is stale.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from pipeline.card import card_svg

SVG_PATH = Path(__file__).resolve().parents[2] / "web" / "public" / "kalibrasyon-karti.svg"


def main() -> None:
    parser = argparse.ArgumentParser(description="Write the printable calibration card.")
    parser.add_argument("--svg", type=Path, default=SVG_PATH)
    args = parser.parse_args()
    args.svg.parent.mkdir(parents=True, exist_ok=True)
    args.svg.write_text(card_svg(), encoding="utf-8", newline="\n")
    print(f"wrote {args.svg}")


if __name__ == "__main__":
    main()
