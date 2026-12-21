"""Cryptography academy companions (docs/CRYPTOGRAPHY.md §4.3): every Python companion runs offline,
checks published test vectors and prints PASS <course id>; the C companions compile warning-free and do
the same. The course bodies are graded like every other catalogue course (test_certificates.py)."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

CONTENT = Path(__file__).resolve().parents[2] / "content"
CODE = json.loads((CONTENT / "cryptography-code.json").read_text(encoding="utf-8"))
COURSES = json.loads((CONTENT / "cryptography.json").read_text(encoding="utf-8"))["courses"]
COMPANIONS = [(course_id, item) for course_id, items in CODE["companions"].items() for item in items]


def test_every_course_has_companions_and_an_exercise():
    ids = [course["id"] for course in COURSES]
    assert len(ids) == 32
    assert sorted(CODE["companions"]) == sorted(ids) == sorted(CODE["exercises"])
    c_files = sorted(item["file"] for _, item in COMPANIONS if item["language"] == "c")
    assert c_files == ["crypto-number-theory.c", "crypto-side-channels.c", "crypto-symmetric-encryption.c"]


@pytest.mark.parametrize("course_id,companion", [pair for pair in COMPANIONS if pair[1]["language"] == "python"], ids=lambda value: value if isinstance(value, str) else "")
def test_python_companion_passes(course_id, companion, tmp_path):
    pytest.importorskip("cryptography", minversion="50.0")
    script = tmp_path / companion["file"]
    script.write_text(companion["content"], encoding="utf-8")
    result = subprocess.run([sys.executable, "-I", str(script)], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-2000:]
    assert result.stdout.strip().splitlines()[-1] == f"PASS {course_id}"
    assert sorted(path.name for path in tmp_path.iterdir()) == [companion["file"]], "companions must not write files"


@pytest.mark.parametrize("course_id,companion", [pair for pair in COMPANIONS if pair[1]["language"] == "c"], ids=lambda value: value if isinstance(value, str) else "")
def test_c_companion_compiles_and_passes(course_id, companion, tmp_path):
    compiler = shutil.which("cc") or shutil.which("gcc") or shutil.which("clang")
    if not compiler:
        pytest.skip("no C compiler")
    source = tmp_path / companion["file"]
    source.write_text(companion["content"], encoding="utf-8")
    binary = tmp_path / "companion"
    build = subprocess.run([compiler, "-std=c11", "-O2", "-Wall", "-Wextra", "-Werror", str(source), "-o", str(binary), "-lm"], capture_output=True, text=True, timeout=120)
    assert build.returncode == 0, build.stderr[-2000:]
    result = subprocess.run([str(binary)], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-2000:]
    assert result.stdout.strip().splitlines()[-1] == f"PASS {course_id}"
