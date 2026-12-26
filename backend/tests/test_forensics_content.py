"""Digital forensics academy (docs/DIGITAL_FORENSICS.md §9, §10): every Python lab solution passes its checks under CPython, every
starter still needs work, the courses are gradable by the server, and the generated files and Indonesian overlays are up to date."""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from app.services.catalog import load_catalog, valid_exam

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / "content"
LAB = json.loads((CONTENT / "digital-forensics-python.json").read_text(encoding="utf-8"))
EXERCISES = {item["id"]: item for item in LAB["exercises"]}


def run(tmp_path: Path, exercise: dict, source: str) -> dict:
    """The same files and the same runner as in the browser; ``-I`` keeps the repository and user packages out."""
    evidence, lab = tmp_path / "evidence", tmp_path / "lab"
    evidence.mkdir()
    lab.mkdir()
    for mount in exercise["mounts"]:
        with zipfile.ZipFile(CONTENT / "digital-forensics" / "packs" / f"{mount['pack']}.zip") as pack:
            (evidence / mount["as"]).write_bytes(pack.read(mount["path"]))
    for name, text in {"harness": LAB["harness"], "work": source, "tests": exercise["tests"], "hidden": exercise["hidden"]}.items():
        (lab / f"{name}.py").write_text(text, encoding="utf-8")
    boot = f"import sys; sys.path.insert(0, {str(lab)!r}); import harness; print(harness.main(hidden=True))"
    done = subprocess.run([sys.executable, "-I", "-c", boot], capture_output=True, text=True, timeout=60, cwd=tmp_path,
                          env={"PATH": os.environ.get("PATH", ""), "VQ_EVIDENCE": str(evidence), "PYTHONIOENCODING": "utf-8"})
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout.splitlines()[-1])


@pytest.mark.parametrize("key", sorted(EXERCISES))
def test_solution_passes_every_check(tmp_path, key):
    report = run(tmp_path, EXERCISES[key], EXERCISES[key]["solution"])
    assert report["error"] == ""
    failed = [item for item in [*report["tests"], *(report["hidden"] or [])] if not item["passed"]]
    assert not failed
    assert report["hidden"], "the hidden checks did not run"


@pytest.mark.parametrize("key", sorted(EXERCISES))
def test_starter_runs_and_still_needs_work(tmp_path, key):
    report = run(tmp_path, EXERCISES[key], EXERCISES[key]["starter"])
    assert report["error"] == "", "the starter must import without an error"
    assert not all(item["passed"] for item in report["tests"])
    assert report["hidden"] is None, "hidden checks run only after the visible ones pass"


def test_every_course_is_gradable():
    courses = [course for course in load_catalog(str(CONTENT))["courses"].values() if course["track"] == "digital-forensics"]
    assert courses
    for course in courses:
        assert valid_exam(course["exam"]), course["id"]
        assert len(course["lessons"]) == 4, course["id"]
        assert course["path"] == f"/digital-forensics/{course['id']}"


@pytest.mark.parametrize("script", ["generate_forensics_json.py", "forensics_i18n.py"])
def test_generated_files_and_overlays_are_current(script):
    done = subprocess.run([sys.executable, str(ROOT / "scripts" / script), "--check"], capture_output=True, text=True, timeout=120, cwd=ROOT)
    assert done.returncode == 0, (done.stdout + done.stderr)[-4000:]


def test_overlay_tool_reports_what_a_translation_lost():
    spec = importlib.util.spec_from_file_location("forensics_i18n", ROOT / "scripts" / "forensics_i18n.py")
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    assert tool.damage("Open EV-003#L11 at 02:00:09.", "Buka EV-003#L11 pada pukul 02:00:09.") == []
    assert tool.damage("Read `fls -r` in notes.txt.", "Baca `fls -r` di catatan.") == ["name 'notes.txt' is missing"]
    assert tool.damage("Row 12 has 3 columns.", "Baris 12 punya 4 kolom.") == ["number 3 is missing"]
    assert tool.damage("one\ntwo", "satu dua") == ["2 lines became 1"]
    assert tool.damage("The value is stored with the record that names it.", "The value is stored with the record that names it.") == ["still English"]
