#!/usr/bin/env python3
"""Builds evidence packs, case briefs and ground truth (docs/DIGITAL_FORENSICS.md §3, §7).

    python3 scripts/forensics_cases/build.py            write everything
    python3 scripts/forensics_cases/build.py CASE ...    write selected cases (and the index)
    python3 scripts/forensics_cases/build.py --check     compare a fresh build with the committed files

``--check`` compares JSON exactly and pack members by SHA-256, not the ZIP bytes: zlib versions compress differently.
A member that embeds a library version (SQLite, zlib streams) can differ on another machine; the check then says so
and names it, while the committed bytes stay the reference that the tests verify.
"""

from __future__ import annotations

import fcntl
import hashlib
import importlib
import io
import json
import os
import pkgutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
OUT = ROOT / "content" / "digital-forensics"
LEVELS = ["beginner", "intermediate", "advanced", "expert"]
INDEX_KEYS = ["id", "version", "code", "kind", "level", "title", "summary", "minutes", "tools", "domains", "exercises"]


def write(path: Path, data: bytes) -> None:
    """Replaces the file in one step, so another build never reads half of it."""
    part = path.with_name(f".{path.name}.{os.getpid()}")
    part.write_bytes(data)
    part.replace(path)


def dump(value) -> str:
    return json.dumps(value, ensure_ascii=False, indent=1) + "\n"


def members(data: bytes) -> dict[str, str]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        return {name: hashlib.sha256(archive.read(name)).hexdigest() for name in archive.namelist()}


def load(names: list[str]):
    package = importlib.import_module("forensics_cases.cases")
    found = sorted(module.name for module in pkgutil.iter_modules(package.__path__))
    wanted = [name.replace("-", "_") for name in names] or found
    for name in wanted:
        case = importlib.import_module(f"forensics_cases.cases.{name}").build()
        assert case.id == name.replace("_", "-"), f"{name} builds {case.id}"
        if problems := case.problems():
            raise SystemExit(f"{case.id}: " + "; ".join(problems))
        yield case


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    if set(sys.argv[1:]) - set(args) - {"--check"}:
        print(__doc__)
        return 2
    check, stale = "--check" in sys.argv, []
    for folder in ("cases", "truth", "packs"):
        (OUT / folder).mkdir(parents=True, exist_ok=True)
    for case in load(args):
        manifest, truth, pack = dump(case.manifest()), dump(case.truth), case.pack()
        targets = {OUT / "cases" / f"{case.id}.json": manifest, OUT / "truth" / f"{case.id}.json": truth}
        zip_path = OUT / "packs" / f"{case.id}.zip"
        if check:
            stale += [str(path.relative_to(ROOT)) for path, text in targets.items() if not path.exists() or path.read_text(encoding="utf-8") != text]
            old = members(zip_path.read_bytes()) if zip_path.exists() else {}
            stale += [f"{zip_path.relative_to(ROOT)}: {name}" for name, digest in members(pack).items() if old.get(name) != digest]
            continue
        for path, text in targets.items():
            write(path, text.encode())
        if not zip_path.exists() or members(zip_path.read_bytes()) != members(pack):
            write(zip_path, pack)
        print(f"{case.id}: {len(case.items)} evidence items, {sum(i['size'] for i in case.items):,} bytes, pack {zip_path.stat().st_size:,} bytes")
    # Several cases can be built at the same time; the index is written by one process after the other.
    guard = open(Path(__file__), "rb")  # noqa: SIM115
    fcntl.flock(guard, fcntl.LOCK_EX)
    ready = [path for path in sorted((OUT / "cases").glob("[a-z]*.json")) if (OUT / "packs" / f"{path.stem}.zip").exists()]
    brief = lambda key, value: [{"id": e["id"], "title": e["title"]} for e in value] if key == "exercises" else value  # noqa: E731
    index = [{key: brief(key, value) for key, value in json.loads(path.read_text(encoding="utf-8")).items() if key in INDEX_KEYS} | {"evidence": len(json.loads(path.read_text(encoding="utf-8"))["evidence"]), "packBytes": (OUT / "packs" / f"{path.stem}.zip").stat().st_size} for path in ready]
    index.sort(key=lambda item: (item["kind"] == "lab", LEVELS.index(item["level"]), item["code"], item["id"]))
    text = dump({"version": 1, "generatedBy": "scripts/forensics_cases/build.py", "cases": index})
    target = OUT / "cases.json"
    if check:
        if not target.exists() or target.read_text(encoding="utf-8") != text:
            stale.append("cases.json")
        print("\n".join(f"stale: {name}" for name in stale) or "Case files match the generator.")
        return 1 if stale else 0
    write(target, text.encode())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
