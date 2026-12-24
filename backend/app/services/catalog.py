"""The course catalogue: every self-study course path listed in ``content/course-catalog.json``.

``course-catalog.json`` is the single registry of course catalogues. Certificates, server-side course
progress, learning paths and search all resolve course ids through this module, so a course
exists for the server exactly when it is listed here with valid content.
"""

from __future__ import annotations

import json
import logging
from functools import lru_cache
from pathlib import Path

from app.domain.errors import InvalidInput

log = logging.getLogger(__name__)

#: Authored difficulty labels mapped to one ordered scale (robotics and vision say "Easy").
DIFFICULTY_LEVELS = {"Easy": 1, "Fundamental": 1, "Intermediate": 2, "Advanced": 3, "Expert": 4}


def _read(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def valid_exam(exam) -> bool:
    """Five questions, unique ids, an 80% pass mark and an answer among each question's options."""
    if not isinstance(exam, dict) or exam.get("passPercent") != 80:
        return False
    questions = exam.get("questions")
    if not isinstance(questions, list) or len(questions) != 5 or any(not isinstance(q, dict) for q in questions):
        return False
    if len({q.get("id") for q in questions}) != 5:
        return False
    return all(q.get("id") and q.get("answerId") in [o.get("id") for o in q.get("options", []) if isinstance(o, dict)]
               for q in questions)


@lru_cache(maxsize=4)
def load_catalog(content_path: str) -> dict:
    """``{"tracks": [...], "courses": {id: course}}`` with each course's ``track`` and ``path`` added.

    Tracks or files that are missing are skipped (and logged) so a partial content directory still
    serves what it has. Duplicate course ids across tracks are a content error and raise.
    """
    root = Path(content_path)
    registry = _read(root / "course-catalog.json")
    entries = registry.get("tracks") if isinstance(registry, dict) else None
    if not isinstance(entries, list):
        log.warning("catalog: %s/course-catalog.json is missing or invalid - no course catalogue", root)
        return {"tracks": [], "courses": {}}
    tracks, courses = [], {}
    for entry in entries:
        if not isinstance(entry, dict) or not all(isinstance(entry.get(k), str) and entry[k] for k in ("id", "title", "file", "key", "route")):
            continue
        data = _read(root / entry["file"])
        items = data.get(entry["key"]) if isinstance(data, dict) else None
        if not isinstance(items, list):
            log.warning("catalog: %s lists %s, which is missing or has no %r list", entry["id"], entry["file"], entry["key"])
            continue
        ids = []
        for course in items:
            if not isinstance(course, dict) or not isinstance(course.get("id"), str) or not course["id"]:
                continue
            if not isinstance(course.get("title"), str) or type(course.get("version")) is not int:
                continue
            if course["id"] in courses:
                raise ValueError(f"Course id {course['id']!r} appears in more than one catalogue")
            courses[course["id"]] = {**course, "track": entry["id"], "path": f"{entry['route']}/{course['id']}"}
            ids.append(course["id"])
        tracks.append({**{k: entry[k] for k in ("id", "title", "route")}, "domain": entry.get("domain"), "course_ids": ids})
    return {"tracks": tracks, "courses": courses}


def catalog_courses(content_path: str) -> dict:
    return load_catalog(content_path)["courses"]


def grade_exam(course: dict, answers: dict) -> int:
    """Grade a complete set of answers to ``course``'s exam; returns the percent (0-100, steps of 20).

    Raises ``InvalidInput`` when a question is unanswered, unknown or answered with an unknown option.
    """
    questions = course["exam"]["questions"]
    if set(answers) != {question["id"] for question in questions}:
        raise InvalidInput("Answer all five questions from this course exam.")
    if any(answers[q["id"]] not in {o["id"] for o in q["options"]} for q in questions):
        raise InvalidInput("An exam answer is not a valid option.")
    return 20 * sum(answers[q["id"]] == q["answerId"] for q in questions)


def course_lesson_ids(course: dict) -> list[str]:
    return [lesson["id"] for lesson in course.get("lessons", []) if isinstance(lesson, dict) and isinstance(lesson.get("id"), str)]


def difficulty_level(course: dict) -> int:
    return DIFFICULTY_LEVELS.get(course.get("difficulty"), 2)


def clear_cache() -> None:
    """Forget loaded content: the catalogue, the learning paths and the search index built from them."""
    from app.services import paths, search  # both import this module

    load_catalog.cache_clear()
    paths.clear_cache()
    search.clear_cache()
