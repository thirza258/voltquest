"""Authored PCB and drone engineering curricula: structure, exam keys and coverage.

The studio engines are tested in the frontend suite. These checks keep the content contract that the
server-side certificate and course-progress paths rely on, and they fail on duplicated ids or an
ungradable exam rather than at certificate issue time.
"""

import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / "content"


def load(name):
    return json.loads((CONTENT / name).read_text(encoding="utf-8"))


@pytest.mark.parametrize(
    ("filename", "prefix", "count"),
    [("pcb-engineering.json", "pcb-", 36), ("drone-engineering.json", "drone-", 20)],
)
def test_track_has_only_complete_courses(filename, prefix, count):
    data = load(filename)
    assert data["reviewedAt"] == "2026-12-10"
    courses = data["courses"]
    assert [course["order"] for course in courses] == list(range(1, count + 1))
    ids = set()
    lesson_ids = set()
    question_ids = set()
    for course in courses:
        assert course["id"].startswith(prefix)
        assert course["version"] == 1
        assert course["title"].startswith(f"{course['order']}. ")
        assert course["difficulty"] in {"Fundamental", "Intermediate", "Advanced", "Expert"}
        assert 20 <= course["minutes"] <= 60
        assert len(course["lessons"]) == 4
        assert len(course["steps"]) == 4
        assert len(course["objectives"]) == 3
        assert isinstance(course["prerequisites"], list)
        assert course["prerequisiteNote"].strip()
        assert course["expected"].strip()
        assert len(course["challenge"]["acceptance"]) >= 3
        assert len(course["sources"]) >= 2
        assert course["id"] not in ids
        ids.add(course["id"])
        for source in course["sources"]:
            assert source["url"].startswith("https://")
        for lesson in course["lessons"]:
            assert lesson["id"] not in lesson_ids
            lesson_ids.add(lesson["id"])
            assert len(lesson["paragraphs"]) == 2
            assert all(len(paragraph.split()) >= 40 for paragraph in lesson["paragraphs"])
            assert lesson["example"].strip() and lesson["pitfall"].strip()
            question = lesson["question"]
            assert question["lessonId"] == lesson["id"]
            assert question["answerId"] in {option["id"] for option in question["options"]}
            assert question["id"] not in question_ids
            question_ids.add(question["id"])
        exam = course["exam"]
        assert exam["passPercent"] == 80
        assert len(exam["questions"]) == 5
        assert all(question["lessonId"] in {lesson["id"] for lesson in course["lessons"]} for question in exam["questions"])
        for question in exam["questions"]:
            assert question["answerId"] in {option["id"] for option in question["options"]}
            assert question["id"] not in question_ids
            question_ids.add(question["id"])


def test_the_two_tracks_have_no_shared_ids_and_every_exam_is_gradable_by_the_server():
    from app.services.catalog import valid_exam

    pcb = load("pcb-engineering.json")["courses"]
    drone = load("drone-engineering.json")["courses"]
    ids = [course["id"] for course in pcb + drone]
    assert len(ids) == len(set(ids)) == 56
    for course in pcb + drone:
        assert valid_exam(course["exam"]), course["id"]
        prompts = [question["prompt"].strip().lower() for question in course["exam"]["questions"]]
        assert len(prompts) == len(set(prompts)), course["id"]


def test_mechanical_pcb_courses_are_expert_level_and_only_depend_on_earlier_courses():
    courses = load("pcb-engineering.json")["courses"]
    mechanical = [course for course in courses if course["order"] > 20]
    assert [course["difficulty"] for course in mechanical] == ["Advanced"] * 8 + ["Expert"] * 8
    order = {course["id"]: course["order"] for course in courses}
    for course in mechanical:
        assert course["tags"] == ["mechanical engineering"]
        assert course["prerequisites"], course["id"]
        assert all(order[required] < course["order"] for required in course["prerequisites"]), course["id"]
        # The answer key must not follow a pattern a learner can guess.
        assert len({question["answerId"] for question in course["exam"]["questions"]}) >= 2, course["id"]


def test_mechanical_pcb_json_matches_its_sources_and_every_calculator_passes():
    """Runs all 16 calculators and compares their numbers with the course text (see the generator)."""
    script = ROOT / "scripts" / "generate_pcb_mechanical_json.py"
    result = subprocess.run([sys.executable, str(script), "--check"], capture_output=True, text=True, timeout=120, check=False)
    assert result.returncode == 0, result.stdout + result.stderr


def test_downloaded_calculators_use_only_the_standard_library():
    import ast

    for course in load("pcb-engineering.json")["courses"]:
        if "code" not in course:
            continue
        imported = set()
        for node in ast.walk(ast.parse(course["code"])):
            if isinstance(node, ast.Import):
                imported |= {name.name.split(".")[0] for name in node.names}
            elif isinstance(node, ast.ImportFrom):
                imported.add(node.module.split(".")[0])
        assert imported <= set(sys.stdlib_module_names), course["id"]
