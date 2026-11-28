"""Run methods over a dataset and write a report (docs/DIGITIZATION.md §6).

    uv run python -m eval.run --dataset synthetic-v1 --method v0_default --method v0_manual \
        --version v0

writes eval/reports/{date}-{version}.md and .json. With `--compare <report.json>` each
summary row also shows the change from that earlier report: a pipeline change is merged
only when the report is not worse than the previous one.
"""

from __future__ import annotations

import argparse
import json
import statistics
import subprocess
import time
from collections import defaultdict
from collections.abc import Callable, Iterable
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np

from eval.dataset import DATA_DIR, SPLITS, Sample, load_dataset
from eval.methods import resolve, warp_quad
from eval.metrics import (
    corner_error_pct,
    delta_e_2000,
    glare_area_pct,
    lpips_available,
    lpips_distance,
    ssim,
)

REPORTS_DIR = Path(__file__).parent / "reports"
WORST_SHOWN = 5


@dataclass
class Row:
    """One sample through one method. None: the metric does not apply."""

    sample: str
    method: str
    corner_error_pct: float | None
    ssim: float | None
    lpips: float | None
    delta_e_mean: float | None
    delta_e_p95: float | None
    glare_in_pct: float | None
    glare_out_pct: float
    ms: float
    groups: dict[str, str]
    error: str | None = None


# Metrics in the summary: key, heading, lower is better, decimals.
SUMMARY: list[tuple[str, str, bool, int]] = [
    ("corner_error_pct", "Köşe hatası %", True, 2),
    ("ssim", "SSIM", False, 3),
    ("lpips", "LPIPS", True, 3),
    ("delta_e_mean", "ΔE00 ort.", True, 2),
    ("delta_e_p95", "ΔE00 p95", True, 2),
    ("glare_out_pct", "Parlama %", True, 2),
    ("ms", "Süre ms", True, 0),
]


def groups_of(sample: Sample) -> dict[str, str]:
    """Conditions a result is broken down by."""
    c = sample.label.conditions
    groups = {"surface": sample.label.surface}
    for key in ("cast", "background", "phone", "light"):
        if key in c:
            groups[key] = str(c[key])
    if "card" in c:
        groups["card"] = str(c["card"]["kind"])
    return groups


def evaluate(sample: Sample, method_name: str) -> Row:
    method = resolve(method_name)
    photo = sample.photo()
    reference = sample.reference()
    h, w = photo.shape[:2]
    groups = groups_of(sample)
    started = time.perf_counter()
    try:
        result = method(sample, photo)
    except Exception as error:  # a failing sample is reported, not fatal
        return Row(sample.label.id, method_name, *([None] * 6), 0.0, 0.0, groups, str(error))
    ms = (time.perf_counter() - started) * 1000

    corner = (
        corner_error_pct(result.corners, sample.label.corners, w, h)
        if result.corners is not None
        else None
    )
    # The work as the photo shows it, cut out at the true corners: the "before" for glare.
    before = warp_quad(photo, sample.label.corners, (reference.shape[1], reference.shape[0])) \
        if reference is not None else None  # fmt: skip
    de = delta_e_2000(result.image, reference) if reference is not None else (None, None)
    return Row(
        sample=sample.label.id,
        method=method_name,
        corner_error_pct=corner,
        ssim=ssim(result.image, reference) if reference is not None else None,
        lpips=lpips_distance(result.image, reference) if reference is not None else None,
        delta_e_mean=de[0],
        delta_e_p95=de[1],
        glare_in_pct=glare_area_pct(before) if before is not None else None,
        glare_out_pct=glare_area_pct(result.image),
        ms=ms,
        groups=groups,
    )


def mean_of(rows: Iterable[Row], key: str) -> float | None:
    values = [getattr(r, key) for r in rows if getattr(r, key) is not None]
    return statistics.fmean(values) if values else None


def summarise(rows: list[Row]) -> dict[str, dict[str, float | None]]:
    by_method: dict[str, list[Row]] = defaultdict(list)
    for row in rows:
        if row.error is None:
            by_method[row.method].append(row)
    return {
        method: {key: mean_of(method_rows, key) for key, *_ in SUMMARY}
        for method, method_rows in by_method.items()
    }


def method_summary(name: str) -> str:
    """The first line of the method's docstring, for the report."""
    doc = resolve(name).__doc__ or ""
    return doc.strip().splitlines()[0] if doc.strip() else name


def fmt(value: float | None, decimals: int) -> str:
    return "—" if value is None else f"{value:.{decimals}f}"


def fmt_delta(value: float | None, before: float | None, lower_better: bool, decimals: int):
    if value is None or before is None:
        return fmt(value, decimals)
    change = value - before
    if round(change, decimals) == 0:
        return f"{value:.{decimals}f} (=)"
    better = change < 0 if lower_better else change > 0
    return f"{value:.{decimals}f} ({change:+.{decimals}f} {'iyi' if better else 'KÖTÜ'})"


def table(headings: list[str], lines: Iterable[list[str]]) -> list[str]:
    out = ["| " + " | ".join(headings) + " |", "|" + "---|" * len(headings)]
    out += ["| " + " | ".join(cells) + " |" for cells in lines]
    return out


def git_commit() -> str:
    try:
        return subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "?"


def pair_lines(
    summary: dict[str, dict[str, float | None]], pairs: list[tuple[str, str]]
) -> list[str]:
    """New method against its baseline, on the same samples: the merge rule in one table."""
    headings = ["Yöntem ↔ temel"] + [title for _, title, *_ in SUMMARY]
    body = []
    for new, base in pairs:
        if new not in summary or base not in summary:
            continue
        body.append(
            [f"`{new}` ↔ `{base}`"]
            + [
                fmt_delta(summary[new][key], summary[base][key], lower, decimals)
                for key, _, lower, decimals in SUMMARY
            ]
        )
    return table(headings, body)


def report_markdown(
    rows: list[Row],
    meta: dict[str, Any],
    previous: dict[str, dict[str, float | None]] | None,
    pairs: list[tuple[str, str]] | None = None,
) -> str:
    summary = summarise(rows)
    lines = [
        f"# Dijitalleştirme ölçümü — {meta['version']}",
        "",
        f"- Tarih: {meta['date']} · commit `{meta['commit']}`",
        f"- Veri seti: `{meta['dataset']}` ({meta['samples']} örnek"
        + (f", yarı `{meta['split']}`" if meta.get("split") else "")
        + ")",
        "- Yöntemler:",
        *(f"  - `{m}`: {method_summary(m)}" for m in meta["methods"]),
        f"- LPIPS: {'var (AlexNet)' if meta['lpips'] else 'yok (`uv sync --extra lpips`)'}",
    ]
    if meta.get("compare"):
        lines.append(f"- Karşılaştırma: `{meta['compare']}`")
    lines += [
        "",
        "Köşe hatası: köşegenin yüzdesi olarak ortalama köşe uzaklığı. SSIM/LPIPS/ΔE00: çıktı "
        "referansın boyutuna getirilip karşılaştırılır (yanlış en-boy oranı hataya dahil). "
        "Parlama: tüm kanalları patlamış alan.",
        "",
        "## Özet",
        "",
    ]
    headings = ["Yöntem"] + [title for _, title, *_ in SUMMARY]
    body = []
    for method, values in summary.items():
        before = (previous or {}).get(method, {})
        body.append(
            [f"`{method}`"]
            + [
                fmt_delta(values[key], before.get(key), lower, decimals)
                for key, _, lower, decimals in SUMMARY
            ]
        )
    lines += table(headings, body)

    if pairs:
        lines += ["", "## Temele göre", ""]
        lines += pair_lines(summary, pairs)

    glare_in = mean_of((r for r in rows if r.error is None), "glare_in_pct")
    if glare_in is not None:
        lines += ["", f"Fotoğraftaki eser alanında ortalama parlama: {glare_in:.2f}%."]

    # Breakdown by condition, ΔE and corner error only: they move with the conditions.
    group_keys = sorted({key for r in rows for key in r.groups})
    for group in group_keys:
        lines += ["", f"## Koşula göre: {group}", ""]
        heads = ["Yöntem", group, "n", "Köşe hatası %", "ΔE00 ort.", "SSIM"]
        body = []
        for method in summary:
            buckets: dict[str, list[Row]] = defaultdict(list)
            for r in rows:
                if r.method == method and r.error is None and group in r.groups:
                    buckets[r.groups[group]].append(r)
            for value in sorted(buckets):
                bucket = buckets[value]
                body.append([
                    f"`{method}`", value, str(len(bucket)),
                    fmt(mean_of(bucket, "corner_error_pct"), 2),
                    fmt(mean_of(bucket, "delta_e_mean"), 2),
                    fmt(mean_of(bucket, "ssim"), 3),
                ])  # fmt: skip
        lines += table(heads, body)

    lines += ["", "## En kötü örnekler (ΔE00 ort.)", ""]
    for method in summary:
        worst = sorted(
            (r for r in rows if r.method == method and r.delta_e_mean is not None),
            key=lambda r: r.delta_e_mean or 0,
            reverse=True,
        )[:WORST_SHOWN]
        lines.append(
            f"- `{method}`: " + ", ".join(f"{r.sample} ({fmt(r.delta_e_mean, 1)})" for r in worst)
        )

    failed = [r for r in rows if r.error is not None]
    if failed:
        lines += ["", "## Hatalar", ""]
        lines += [f"- `{r.method}` {r.sample}: {r.error}" for r in failed]
    return "\n".join(lines) + "\n"


def run(
    dataset: Path,
    methods: list[str],
    progress: Callable[[str], None] = print,
    split: str | None = None,
) -> list[Row]:
    samples = list(load_dataset(dataset, split))
    if not samples:
        raise SystemExit(f"no samples in {dataset}")
    rows = []
    for index, sample in enumerate(samples, 1):
        for method in methods:
            rows.append(evaluate(sample, method))
        progress(f"[{index}/{len(samples)}] {sample.label.id}")
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate digitization methods.")
    parser.add_argument("--dataset", default="synthetic-v1", help="folder under eval/data")
    parser.add_argument("--method", action="append", required=True, dest="methods")
    parser.add_argument("--version", required=True, help="pipeline version, e.g. v0 or 1.0.0")
    parser.add_argument("--compare", type=Path, help="an earlier report .json")
    parser.add_argument("--out", type=Path, default=REPORTS_DIR)
    parser.add_argument(
        "--split", choices=SPLITS, help="a: the half parameters are tuned on; b: held out"
    )
    parser.add_argument(
        "--pair", action="append", default=[], metavar="NEW:BASE",
        help="compare two methods of this run, e.g. v1_auto:v0_default",
    )  # fmt: skip
    args = parser.parse_args()

    dataset = Path(args.dataset)
    if not dataset.is_absolute() and not dataset.exists():
        dataset = DATA_DIR / args.dataset
    rows = run(dataset, args.methods, split=args.split)
    pairs = [tuple(p.split(":", 1)) for p in args.pair]

    previous = None
    if args.compare:
        previous = json.loads(args.compare.read_text(encoding="utf-8"))["summary"]
    meta = {
        "version": args.version,
        "date": date.today().isoformat(),
        "commit": git_commit(),
        "dataset": dataset.name,
        "samples": len({r.sample for r in rows}),
        "methods": args.methods,
        "lpips": lpips_available(),
        "compare": str(args.compare.name) if args.compare else None,
        "split": args.split,
    }
    args.out.mkdir(parents=True, exist_ok=True)
    stem = f"{meta['date']}-{args.version}-{dataset.name}" + (
        f"-{args.split}" if args.split else ""
    )
    markdown = report_markdown(rows, meta, previous, pairs)
    (args.out / f"{stem}.md").write_text(markdown, encoding="utf-8", newline="\n")
    data = {"meta": meta, "summary": summarise(rows), "rows": [asdict(r) for r in rows]}
    text = json.dumps(data, ensure_ascii=False, indent=1, default=_json_default)
    (args.out / f"{stem}.json").write_text(text + "\n", encoding="utf-8", newline="\n")
    print(f"report: {args.out / (stem + '.md')}")


def _json_default(value: Any) -> Any:
    if isinstance(value, np.floating | np.integer):
        return value.item()
    raise TypeError(type(value))


if __name__ == "__main__":
    main()
