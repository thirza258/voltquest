"""Server-side course progress (PRD VQ-005): reads, server-graded attempts, version resets, import."""

from __future__ import annotations

from pathlib import Path

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.db.models import CourseExamAttempt
from app.db.session import session_scope
from app.services import audit, course_progress
from app.services.catalog import catalog_courses, course_lesson_ids, grade_exam

CONTENT = Path(__file__).resolve().parents[2] / "content"


@pytest.fixture()
def courses(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "content_dir", str(CONTENT))
    return catalog_courses(str(CONTENT))


@pytest.fixture()
def course(courses):
    return courses["robot-arm-basics"] if "robot-arm-basics" in courses else next(iter(courses.values()))


def answers_for(course, wrong=0):
    answers = {q["id"]: q["answerId"] for q in course["exam"]["questions"]}
    for question in course["exam"]["questions"][:wrong]:
        answers[question["id"]] = next(o["id"] for o in question["options"] if o["id"] != question["answerId"])
    return answers


def test_every_catalogue_exam_grades_its_own_answer_key(courses):
    assert len(courses) == 289
    for course in courses.values():
        assert grade_exam(course, answers_for(course)) == 100
        assert grade_exam(course, answers_for(course, wrong=2)) == 60


def test_progress_needs_a_player(client, courses):
    assert client.get("/api/course-progress").status_code == 401


def test_reads_are_stored_in_lesson_order_and_can_be_unmarked(client, guest, course):
    headers, _ = guest
    assert client.get("/api/course-progress", headers=headers).json() == {"progress": []}
    lessons = course_lesson_ids(course)
    url = f"/api/course-progress/{course['id']}"
    saved = client.put(url, json={"course_version": course["version"], "read": list(reversed(lessons))}, headers=headers)
    assert saved.status_code == 200 and saved.json()["read"] == lessons
    assert saved.json()["attempts"] == 0 and saved.json()["passed"] is False
    unmarked = client.put(url, json={"course_version": course["version"], "read": lessons[1:]}, headers=headers)
    assert unmarked.json()["read"] == lessons[1:]
    listed = client.get("/api/course-progress", headers=headers).json()["progress"]
    assert [entry["course_id"] for entry in listed] == [course["id"]]


def test_reads_reject_unknown_courses_lessons_and_old_versions(client, guest, course):
    headers, _ = guest
    url = f"/api/course-progress/{course['id']}"
    assert client.put("/api/course-progress/no-such-course", json={"course_version": 1, "read": []},
                      headers=headers).status_code == 404
    assert client.put(url, json={"course_version": course["version"], "read": ["not-a-lesson"]},
                      headers=headers).status_code == 422
    stale = client.put(url, json={"course_version": course["version"] + 1, "read": []}, headers=headers)
    assert stale.status_code == 409


def test_exam_attempts_are_graded_on_the_server(client, guest, course):
    headers, player = guest
    url = f"/api/course-progress/{course['id']}/attempts"
    failed = client.post(url, json={"course_version": course["version"], "answers": answers_for(course, wrong=2)}, headers=headers)
    assert failed.status_code == 200
    assert failed.json()["percent"] == 60 and failed.json()["passed"] is False
    passed = client.post(url, json={"course_version": course["version"], "answers": answers_for(course)}, headers=headers)
    body = passed.json()
    assert body["percent"] == 100 and body["passed"] is True
    assert body["progress"]["attempts"] == 2 and body["progress"]["best_percent"] == 100 and body["progress"]["last_percent"] == 100
    again = client.post(url, json={"course_version": course["version"], "answers": answers_for(course, wrong=1)}, headers=headers)
    assert again.json()["progress"]["best_percent"] == 100 and again.json()["progress"]["last_percent"] == 80

    bad = answers_for(course)
    bad[next(iter(bad))] = "not-an-option"
    assert client.post(url, json={"course_version": course["version"], "answers": bad}, headers=headers).status_code == 422
    with session_scope() as db:
        attempts = db.scalars(select(CourseExamAttempt).where(CourseExamAttempt.player_id == player["id"])).all()
        assert sorted(attempt.percent for attempt in attempts) == [60, 80, 100]
    # Attempts do not award campaign XP.
    assert client.get("/api/players/me", headers=headers).json()["xp"] == player["xp"]


def test_exam_attempts_are_rate_limited(client, guest, course, monkeypatch):
    monkeypatch.setattr(course_progress.exam_budget, "per_subject", 2)
    headers, _ = guest
    url = f"/api/course-progress/{course['id']}/attempts"
    body = {"course_version": course["version"], "answers": answers_for(course)}
    assert client.post(url, json=body, headers=headers).status_code == 200
    assert client.post(url, json=body, headers=headers).status_code == 200
    blocked = client.post(url, json=body, headers=headers)
    assert blocked.status_code == 429 and blocked.json()["detail"] == "exam_rate_limited"


def test_a_new_course_version_resets_progress(client, guest, course, courses, monkeypatch):
    headers, _ = guest
    client.put(f"/api/course-progress/{course['id']}", json={"course_version": course["version"],
               "read": course_lesson_ids(course)}, headers=headers)
    client.post(f"/api/course-progress/{course['id']}/attempts",
                json={"course_version": course["version"], "answers": answers_for(course)}, headers=headers)

    revised = {**courses, course["id"]: {**course, "version": course["version"] + 1}}
    monkeypatch.setattr(course_progress, "_courses", lambda: revised)
    assert client.get("/api/course-progress", headers=headers).json() == {"progress": []}
    fresh = client.put(f"/api/course-progress/{course['id']}", json={"course_version": course["version"] + 1, "read": []},
                       headers=headers).json()
    assert fresh["course_version"] == course["version"] + 1
    assert fresh["attempts"] == 0 and fresh["best_percent"] is None and fresh["read"] == []


def test_browser_progress_imports_once_and_stays_self_reported(client, guest, course, courses):
    headers, player = guest
    lessons = course_lesson_ids(course)
    client.put(f"/api/course-progress/{course['id']}", json={"course_version": course["version"], "read": lessons[:1]},
               headers=headers)
    other = next(c for c in courses.values() if c["id"] != course["id"])
    entries = {
        course["id"]: {"version": course["version"], "read": lessons[1:], "attempts": 3, "bestPercent": 100, "lastPercent": 80},
        other["id"]: {"version": other["version"] + 5, "read": [], "attempts": 1, "bestPercent": 80},
        "no-such-course": {"version": 1, "read": ["x"]},
    }
    first = client.post("/api/course-progress/import", json={"entries": entries}, headers=headers)
    assert first.status_code == 200
    body = first.json()
    assert body["imported"] == 1 and body["skipped"] == sorted([other["id"], "no-such-course"])
    entry = body["progress"][0]
    assert entry["read"] == lessons
    assert entry["imported_attempts"] == 3 and entry["imported_best_percent"] == 100
    assert entry["attempts"] == 0 and entry["best_percent"] is None and entry["passed"] is False

    again = client.post("/api/course-progress/import", json={"entries": entries}, headers=headers).json()
    assert again["progress"][0] == {**entry, "updated_at": again["progress"][0]["updated_at"]}
    with session_scope() as db:
        assert [e.action for e in audit.events(db, actor_id=player["id"], action="progress.imported")] == ["progress.imported"] * 2


def test_import_rejects_malformed_entries(client, guest, course):
    headers, _ = guest
    bad_percent = {course["id"]: {"version": course["version"], "attempts": 1, "bestPercent": 55}}
    assert client.post("/api/course-progress/import", json={"entries": bad_percent}, headers=headers).status_code == 422
    bad_id = {"../etc": {"version": 1}}
    assert client.post("/api/course-progress/import", json={"entries": bad_id}, headers=headers).status_code == 422


def test_progress_follows_a_claimed_account_to_another_device(client, guest, course):
    headers, _ = guest
    client.put(f"/api/course-progress/{course['id']}", json={"course_version": course["version"],
               "read": course_lesson_ids(course)[:2]}, headers=headers)
    credentials = {"username": "progress_user", "password": "a-local-test-password"}
    assert client.post("/api/players/claim", json=credentials, headers=headers).status_code == 200
    login = client.post("/api/auth/login", json=credentials).json()
    other_device = {"Authorization": f"Bearer {login['token']}"}
    listed = client.get("/api/course-progress", headers=other_device).json()["progress"]
    assert listed[0]["read"] == course_lesson_ids(course)[:2]


def test_progress_is_private_to_each_player(client, guest, course):
    headers, _ = guest
    client.put(f"/api/course-progress/{course['id']}", json={"course_version": course["version"],
               "read": course_lesson_ids(course)}, headers=headers)
    other = {"Authorization": f"Bearer {client.post('/api/players/guest').json()['token']}"}
    assert client.get("/api/course-progress", headers=other).json() == {"progress": []}
    client.put(f"/api/course-progress/{course['id']}", json={"course_version": course["version"], "read": []}, headers=other)
    mine = client.get("/api/course-progress", headers=headers).json()["progress"]
    assert mine[0]["read"] == course_lesson_ids(course)
