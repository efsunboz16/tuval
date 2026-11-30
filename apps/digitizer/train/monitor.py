"""A local page to watch the training data being made and the model training, live.

    uv run python -m train.monitor            # → http://127.0.0.1:8765

Reads only what make_data.py, train.py and tune_s1.py write (train/data/scenes,
train/runs/<run>, train/data/tune_all.txt) and asks nvidia-smi about the GPU. Standard
library only; listens on 127.0.0.1, so nothing leaves the computer.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).parent
SCENES = HERE / "data" / "scenes"
RUNS = HERE / "runs"
PAGE = HERE / "monitor.html"
TUNE = HERE / "data" / "tune_all.txt"
EVAL_DATA = HERE.parent / "eval" / "data"
TUNE_SETS = ("real-v1", "phone-v1", "synthetic-v1", "synthetic-v2", "synthetic-card",
             "synthetic-burst")  # fmt: skip


_listing: dict = {"key": None, "times": []}


def _scene_times() -> list[tuple[float, str]]:
    """(mtime, name) of every mask, oldest first; listed again only when the folder
    changed (thousands of stat calls every poll kept a core busy)."""
    if not SCENES.exists():
        return []
    key = SCENES.stat().st_mtime_ns
    if key != _listing["key"]:
        with os.scandir(SCENES) as entries:
            times = [(e.stat().st_mtime, e.name[:-4]) for e in entries if e.name.endswith(".png")]
        _listing.update(key=key, times=sorted(times))
    return _listing["times"]


def _scenes(target: int) -> dict:
    times = _scene_times()
    now = time.time()
    recent = sum(1 for t, _ in times[-2000:] if now - t < 120)
    return {
        "made": len(times),
        "target": target,
        "perMinute": recent / 2,
        "latest": [name for _, name in times[-8:]][::-1],
    }


def _run(name: str | None) -> dict | None:
    if not RUNS.exists():
        return None
    runs = [p for p in RUNS.iterdir() if p.is_dir() and p.name != "smoke"]
    if name:
        runs = [p for p in runs if p.name == name]
    if not runs:
        return None
    run = max(runs, key=lambda p: p.stat().st_mtime)

    def read(file: str):
        path = run / file
        try:
            return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
        except json.JSONDecodeError:
            return None  # caught mid-write; the next poll reads it

    preview = run / "preview.jpg"
    return {
        "name": run.name,
        "history": read("history.json") or [],
        "progress": read("progress.json"),
        "preview": preview.stat().st_mtime if preview.exists() else None,
    }


_totals: dict[str, int] = {}


def _split_a_count(name: str) -> int:
    """Samples of a set in split `a` (what tune_s1.py goes through), counted once."""
    if name not in _totals:
        from eval.dataset import split_of

        folder = EVAL_DATA / name
        labels = folder.glob("*/label.json") if folder.exists() else []
        _totals[name] = sum(1 for label in labels if split_of(label.parent.name) == "a")
    return _totals[name]


def _tune() -> dict | None:
    """tune_s1.py's progress: one line per sample, `<set> <id> conf <c> name=err ...`."""
    if not TUNE.exists():
        return None
    lines = TUNE.read_text(encoding="utf-8", errors="replace").splitlines()
    sets: dict[str, dict] = {}
    variants: list[str] = []
    done_total = 0
    for line in lines:
        parts = line.split()
        if len(parts) < 5 or parts[2] != "conf" or "=" not in parts[4]:
            continue
        values = dict(part.split("=", 1) for part in parts[4:] if "=" in part)
        if not variants:
            variants = list(values)
        entry = sets.setdefault(parts[0], {"errors": {v: [] for v in variants}, "last": ""})
        for v in variants:
            if v in values:
                entry["errors"][v].append(float(values[v]))
        entry["last"] = parts[1]
        done_total += 1
    names = list(dict.fromkeys([*TUNE_SETS, *sets]))
    rows = []
    for name in names:
        errors = sets.get(name, {}).get("errors", {})
        done = len(next(iter(errors.values()), []))
        means = {v: sum(e) / len(e) for v, e in errors.items() if e}
        medians = {v: sorted(e)[len(e) // 2] for v, e in errors.items() if e}
        rows.append({
            "name": name, "done": done, "total": _split_a_count(name),
            "means": means, "medians": medians, "last": sets.get(name, {}).get("last"),
        })  # fmt: skip
    stat = TUNE.stat()
    started = getattr(stat, "st_birthtime", None) or stat.st_ctime
    return {
        "variants": variants,
        "sets": rows,
        "done": done_total,
        "total": sum(r["total"] for r in rows),
        "started": started,
        "updated": stat.st_mtime,
        "finished": any(line.startswith("SUMMARY") for line in lines),
        "failed": any("Traceback" in line for line in lines),
    }


def _gpu() -> dict | None:
    query = "name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw"
    try:
        out = subprocess.run(
            ["nvidia-smi", f"--query-gpu={query}", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=5, check=True,
        ).stdout.strip().splitlines()[0]  # fmt: skip
    except (OSError, subprocess.SubprocessError, IndexError):
        return None
    name, util, used, total, temp, power = (v.strip() for v in out.split(","))
    return {
        "name": name, "util": float(util), "memUsed": float(used), "memTotal": float(total),
        "temp": float(temp), "power": float(power) if power not in ("[N/A]", "") else None,
    }  # fmt: skip


class Handler(BaseHTTPRequestHandler):
    target = 10000
    run_name: str | None = None

    def log_message(self, *_: object) -> None:  # quiet
        pass

    def _send(self, body: bytes, kind: str) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        url = urlparse(self.path)
        if url.path == "/":
            self._send(PAGE.read_bytes(), "text/html; charset=utf-8")
        elif url.path == "/status":
            status = {
                "scenes": _scenes(self.target),
                "run": _run(self.run_name),
                "tune": _tune(),
                "gpu": _gpu(),
                "now": time.time(),
            }
            self._send(json.dumps(status).encode("utf-8"), "application/json")
        elif url.path in ("/scene", "/preview"):
            name = parse_qs(url.query).get("name", [""])[0]
            if url.path == "/scene":
                path = SCENES / f"{name}.jpg"
                ok = name.isdigit() and path.exists()
            else:
                path = RUNS / name / "preview.jpg"
                ok = name.replace("-", "").replace("_", "").isalnum() and path.exists()
            if not ok:
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            self._send(path.read_bytes(), "image/jpeg")
        else:
            self.send_error(HTTPStatus.NOT_FOUND)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--target", type=int, default=10000, help="scenes make_data is making")
    parser.add_argument("--run", default=None, help="default: the latest run")
    args = parser.parse_args()
    Handler.target, Handler.run_name = args.target, args.run
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"http://127.0.0.1:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
