#!/usr/bin/env python3
"""Runs one Python exercise the way backend/tests/test_forensics_content.py does, and also its known wrong and right variants.

    python3 docs/forensics-handoff/tools/run_exercise.py EXERCISE           solution and right variants must pass, starter and wrong variants must fail
    python3 docs/forensics-handoff/tools/run_exercise.py EXERCISE FILE.py   one file, with the message of every check

The evidence comes from the packs in `mounts`. While a pack is missing, or with GOLDEN=1, it comes from the samples that
variants/<exercise>.json names. That file also holds the wrong variants as text replacements in solution.py; variants/<exercise>/
holds whole files named wrong_*.py and right_*.py. Both are optional.
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
LAB = ROOT / "scripts/forensics_courses/python"


def spec_of(name: str) -> dict:
    path = next((LAB / name / file for file in ("exercise.json", "exercise.draft.json") if (LAB / name / file).exists()), None)
    return json.loads(path.read_text(encoding="utf-8")) if path else {"mounts": []}


def variants_of(name: str) -> dict:
    path = HERE / f"variants/{name}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def evidence(name: str, target: Path) -> str:
    mounts, golden = spec_of(name)["mounts"], variants_of(name).get("golden", {})
    packs = {mount["pack"]: ROOT / f"content/digital-forensics/packs/{mount['pack']}.zip" for mount in mounts}
    if mounts and all(path.exists() for path in packs.values()) and not os.environ.get("GOLDEN"):
        for mount in mounts:
            with zipfile.ZipFile(packs[mount["pack"]]) as pack:
                (target / mount["as"]).write_bytes(pack.read(mount["path"]))
        return "pack"
    if not golden:
        sys.exit(f"the pack of {name} is missing and variants/{name}.json names no samples")
    for file, sample in golden.items():
        (target / file).write_bytes((ROOT / "scripts/forensics_cases/golden" / sample).read_bytes())
    return "golden"


def run(name: str, source: str) -> tuple[str, dict | None, str]:
    with tempfile.TemporaryDirectory() as folder:
        files, lab = Path(folder) / "evidence", Path(folder) / "lab"
        files.mkdir()
        lab.mkdir()
        where = evidence(name, files)
        before = {path.name: path.read_bytes() for path in files.iterdir()}
        parts = {"harness": (LAB / "harness.py").read_text(encoding="utf-8"), "work": source,
                 "tests": (LAB / name / "tests.py").read_text(encoding="utf-8"), "hidden": (LAB / name / "hidden.py").read_text(encoding="utf-8")}
        for part, text in parts.items():
            (lab / f"{part}.py").write_text(text, encoding="utf-8")
        start = time.time()
        code = f"import sys; sys.path.insert(0, {str(lab)!r}); import harness; print(harness.main(hidden=True))"
        done = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True, text=True, timeout=120, cwd=folder,
                              env={"PATH": os.environ["PATH"], "VQ_EVIDENCE": str(files), "PYTHONIOENCODING": "utf-8"})
        if done.returncode:
            return where, None, done.stderr
        report = json.loads(done.stdout.splitlines()[-1])
        report |= {"seconds": round(time.time() - start, 2), "untouched": {path.name: path.read_bytes() for path in files.iterdir()} == before}
        return where, report, done.stderr


def line(report: dict | None) -> str:
    if report is None:
        return "CRASH"
    count = lambda checks: "-" if checks is None else f"{sum(check['passed'] for check in checks)}/{len(checks)}"
    return (f"visible {count(report['tests'])} hidden {count(report['hidden'])}" + (f" ERROR {report['error']}" if report["error"] else "")
            + f"  {report['seconds']}s" + ("" if report["untouched"] else "  EVIDENCE CHANGED"))


def passed(report: dict | None) -> bool:
    return bool(report and not report["error"] and report["hidden"] and all(check["passed"] for check in report["tests"] + report["hidden"]))


def jobs(name: str) -> list[tuple[str, str, bool]]:
    solution = (LAB / name / "solution.py").read_text(encoding="utf-8")
    items = [("solution", solution, True), ("starter", (LAB / name / "starter.py").read_text(encoding="utf-8"), False)]
    for label, pairs in variants_of(name).get("wrong", {}).items():
        text = solution
        for old, new in pairs:
            if text.count(old) != 1:
                sys.exit(f"variant {label} does not fit solution.py any more: {old!r}")
            text = text.replace(old, new)
        items.append((f"wrong/{label}", text, False))
    for path in sorted((HERE / "variants" / name).glob("*.py")):
        items.append((path.stem, path.read_text(encoding="utf-8"), path.stem.startswith("right")))
    return items


def main() -> int:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    name = sys.argv[1]
    if len(sys.argv) > 2:
        where, report, errors = run(name, Path(sys.argv[2]).read_text(encoding="utf-8"))
        print(where, line(report), errors[-1500:], sep="\n")
        for part in ("tests", "hidden"):
            for check in (report or {}).get(part) or []:
                print("  ", "ok " if check["passed"] else "BAD", part, check["name"], "|", check["message"])
        return 0 if passed(report) else 1
    bad = 0
    for label, source, wanted in jobs(name):
        where, report, errors = run(name, source)
        right = passed(report) == wanted
        if label == "starter":                                              # it has to run and to fail
            right = bool(report) and not report["error"] and not passed(report)
        bad += not right
        failing = [check["name"] for part in ("tests", "hidden") for check in (report or {}).get(part) or [] if not check["passed"]]
        print("ok  " if right else "FAIL", where, label.ljust(26), line(report), ("| fails: " + "; ".join(failing[:3])) if failing else "")
        if wanted and not right:
            print(errors[-1500:])
    print("ALL AS EXPECTED" if not bad else f"{bad} UNEXPECTED")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
