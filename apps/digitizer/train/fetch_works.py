"""Downloads public-domain (CC0) works from the Art Institute of Chicago to train on.

    uv run python -m train.fetch_works --count 500

The seed works (seed/assets) are left out: the evaluation sets are made of them, and a
work the model has seen would flatter it. Images land in train/data/works/ with a
manifest, at 843 px wide (AIC's always-available IIIF size; training renders far smaller).
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any

import httpx2 as httpx

from eval.synth import SEED_ASSETS

API = "https://api.artic.edu/api/v1/artworks/search"
FIELDS = "id,title,artist_title,date_display,image_id,artwork_type_title,is_public_domain"
# Flat works the app digitizes; sculpture, textiles and objects are not.
FLAT_TYPES = {"Painting", "Print", "Drawing and Watercolor", "Photograph", "Miniature Painting"}
IIIF = "https://www.artic.edu/iiif/2/{image_id}/full/843,/0/default.jpg"
# A plain client name, as AIC asks of scripts; no personal contact details. The image
# server refuses the HTTP library's default User-Agent.
HEADERS = {"AIC-User-Agent": "tuval-digitizer-train", "User-Agent": "tuval-digitizer-train"}
# The search serves at most 1000 results per query.
MAX_PAGE = 10
OUT = Path(__file__).parent / "data" / "works"


def seed_ids() -> set[int]:
    manifest = json.loads((SEED_ASSETS / "manifest.json").read_text(encoding="utf-8"))
    return {
        int(e["source"]["objectId"])
        for e in manifest["artworks"].values()
        if e["source"]["museum"] == "aic"
    }


def search_page(client: httpx.Client, page: int, flat_type: str) -> list[dict[str, Any]]:
    query = {
        "query": {
            "bool": {
                "must": [
                    {"term": {"is_public_domain": True}},
                    {"term": {"artwork_type_title.keyword": flat_type}},
                    {"exists": {"field": "image_id"}},
                ]
            }
        },
        "fields": FIELDS,
        "limit": 100,
        "page": page,
    }
    # The search takes its Elasticsearch query as JSON in `params` (POST is refused).
    response = client.get(API, params={"params": json.dumps(query)}, headers=HEADERS, timeout=30)
    response.raise_for_status()
    return response.json()["data"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--count", type=int, default=500)
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    manifest_path = OUT / "manifest.json"
    manifest: dict[str, Any] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    )
    skip = seed_ids()
    per_type = {"Painting": 0.45, "Print": 0.25, "Drawing and Watercolor": 0.25}
    per_type["Photograph"] = 0.05
    with httpx.Client(follow_redirects=True) as client:
        for flat_type, share in per_type.items():
            want = round(args.count * share)
            have = sum(1 for e in manifest.values() if e["type"] == flat_type)
            page = 1
            while have < want and page <= MAX_PAGE:
                for item in search_page(client, page, flat_type):
                    if have >= want:
                        break
                    key = f"aic-{item['id']}"
                    if item["id"] in skip or key in manifest or not item.get("image_id"):
                        continue
                    image = client.get(IIIF.format(image_id=item["image_id"]), headers=HEADERS)
                    if image.status_code != 200 or len(image.content) < 10_000:
                        continue
                    (OUT / f"{key}.jpg").write_bytes(image.content)
                    manifest[key] = {
                        "file": f"{key}.jpg",
                        "type": flat_type,
                        "title": item.get("title"),
                        "artist": item.get("artist_title"),
                        "license": "CC0-1.0",
                    }
                    have += 1
                    time.sleep(0.25)  # polite to the museum's server
                page += 1
                manifest_path.write_text(
                    json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8"
                )
            print(f"{flat_type}: {have}")
    print(f"{len(manifest)} works -> {OUT}")


if __name__ == "__main__":
    main()
