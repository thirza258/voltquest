"""Learning paths and competencies (PRD VQ-003, VQ-004, VQ-006, VQ-007): content rules and progress rules."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.db.models import AuditEvent, PathEnrollment, Player
from app.db.session import session_scope
from app.services import course_progress, paths
from app.services.catalog import catalog_courses

CONTENT = Path(__file__).resolve().parents[2] / "content"
DOCUMENT = json.loads((CONTENT / "paths.json").read_text(encoding="utf-8"))
NETWORK = "network-engineer"


@pytest.fixture()
def courses(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "content_dir", str(CONTENT))
    return catalog_courses(str(CONTENT))


def answers_for(course, wrong=0):
    answers = {q["id"]: q["answerId"] for q in course["exam"]["questions"]}
    for question in course["exam"]["questions"][:wrong]:
        answers[question["id"]] = next(o["id"] for o in question["options"] if o["id"] != question["answerId"])
    return answers


def take_exam(client, headers, course, wrong=0):
    response = client.post(f"/api/course-progress/{course['id']}/attempts",
                           json={"course_version": course["version"], "answers": answers_for(course, wrong)}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def import_passes(client, headers, courses, course_ids):
    entries = {cid: {"version": courses[cid]["version"], "read": [], "attempts": 1, "bestPercent": 100} for cid in course_ids}
    response = client.post("/api/course-progress/import", json={"entries": entries}, headers=headers)
    assert response.status_code == 200 and response.json()["imported"] == len(course_ids)


def progress(client, headers, path_id=NETWORK):
    response = client.get(f"/api/paths/{path_id}/progress", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    body["status"] = {m["module_id"]: m["status"] for m in body["modules"]}
    body["passed_by"] = {c["course_id"]: c["passed_by"] for c in body["courses"]}
    body["competency"] = {c["competency_id"]: c for c in body["competencies"]}
    return body


def module_courses(path_id, module_id):
    path = next(p for p in DOCUMENT["paths"] if p["id"] == path_id)
    return next(m["courses"] for m in path["modules"] if m["id"] == module_id)


# --- content ---------------------------------------------------------------------------------


def test_shipped_paths_and_competencies_are_valid():
    courses = catalog_courses(str(CONTENT))
    assert paths.validate(DOCUMENT, courses) == []
    loaded = paths.load_paths(str(CONTENT))
    assert len(loaded["paths"]) == len(DOCUMENT["paths"]) == 19
    assert len(loaded["competencies"]) == len(DOCUMENT["competencies"])
    # The PRD's example competencies (3.1-CF1..CF13) exist and are backed by courses.
    for competency in ("network-fundamentals", "ip-addressing", "subnetting", "routing", "switching", "network-security",
                       "network-troubleshooting", "c-programming", "microcontroller-architecture", "gpio",
                       "sensors-actuators", "serial-communication", "embedded-debugging"):
        assert loaded["competencies"][competency]["courses"]
    # Every path ends in a required capstone module.
    for path in DOCUMENT["paths"]:
        assert any(module["id"] == "capstone" and not module["optional"] for module in path["modules"]), path["id"]


def _broken(mutate):
    document = copy.deepcopy(DOCUMENT)
    mutate(document)
    return paths.validate(document, catalog_courses(str(CONTENT)))


def _network(document, path_id=NETWORK):
    return next(p for p in document["paths"] if p["id"] == path_id)


def _module(document, module_id, path_id=NETWORK):
    return next(m for m in _network(document, path_id)["modules"] if m["id"] == module_id)


@pytest.mark.parametrize(("mutate", "message"), [
    (lambda d: _network(d)["modules"].append({**_module(d, "routing"), "courses": ["cyber-sql"]}), "duplicate id"),
    (lambda d: _module(d, "routing")["courses"].append("net-vlans"), "already in module switching"),
    (lambda d: _module(d, "routing")["courses"].append("no-such-course"), "unknown course no-such-course"),
    (lambda d: _module(d, "foundations")["requires"].append("routing"), "not an earlier module"),
    (lambda d: _module(d, "routing").update(optional=True), "cannot require the optional module routing"),
    (lambda d: _module(d, "io-timing", "embedded-systems").update(requires=["circuits"]),
     "programming-analog needs programming-cpp"),
    (lambda d: _network(d).update(nextSteps=["no-such-path"]), "not another path"),
    (lambda d: _network(d).update(objectives=[]), "objectives"),
    (lambda d: [m.update(optional=True) for m in _network(d)["modules"]], "at least one module must be required"),
    (lambda d: d["competencies"][0]["courses"].append("no-such-course"), "unknown course no-such-course"),
    (lambda d: d["competencies"][0].update(masteryThreshold=0), "masteryThreshold"),
    (lambda d: d["competencies"][0].update(requiredSkills=["no-such-skill"]), "not another competency"),
    (lambda d: [d["competencies"][0].update(requiredSkills=[d["competencies"][1]["id"]]),
                d["competencies"][1].update(requiredSkills=[d["competencies"][0]["id"]])], "form a cycle"),
])
def test_validation_rejects_broken_paths(mutate, message):
    errors = _broken(mutate)
    assert any(message in error for error in errors), errors


def test_a_broken_document_serves_no_paths(tmp_path):
    for entry in json.loads((CONTENT / "course-catalog.json").read_text(encoding="utf-8"))["tracks"]:
        target = tmp_path / entry["file"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.symlink_to(CONTENT / entry["file"])
    (tmp_path / "course-catalog.json").symlink_to(CONTENT / "course-catalog.json")
    document = copy.deepcopy(DOCUMENT)
    document["paths"][0]["modules"][0]["courses"].append("no-such-course")
    (tmp_path / "paths.json").write_text(json.dumps(document), encoding="utf-8")
    assert paths.load_paths(str(tmp_path)) == {"paths": {}, "competencies": {}}
    assert paths.load_paths(str(tmp_path / "missing")) == {"paths": {}, "competencies": {}}


# --- definitions -----------------------------------------------------------------------------


def test_paths_are_listed_with_computed_estimates(client, courses):
    listed = client.get("/api/paths").json()["paths"]
    assert [p["id"] for p in listed] == [p["id"] for p in DOCUMENT["paths"]]
    network = next(p for p in listed if p["id"] == NETWORK)
    required = [c for m in _network(DOCUMENT)["modules"] if not m["optional"] for c in m["courses"]]
    assert network["course_count"] == len(required) and network["optional_course_count"] == 3
    assert network["estimated_minutes"] == sum(courses[c]["minutes"] for c in required)
    assert network["difficulty_from"] == "Fundamental" and network["difficulty_to"] == "Advanced"

    detail = client.get(f"/api/paths/{NETWORK}").json()
    assert [m["id"] for m in detail["modules"]] == [m["id"] for m in _network(DOCUMENT)["modules"]]
    first = detail["modules"][0]["courses"][0]
    assert first == {"id": "net-foundations", "title": courses["net-foundations"]["title"], "track": "networking",
                     "path": courses["net-foundations"]["path"], "difficulty": courses["net-foundations"]["difficulty"],
                     "minutes": courses["net-foundations"]["minutes"], "lessons": len(courses["net-foundations"]["lessons"])}
    assert {"id": "security-engineer", "title": "Application & Network Security"} in detail["next_steps"]
    assert "subnetting" in [c["id"] for c in detail["competencies"]]
    assert client.get("/api/paths/no-such-path").status_code == 404
    competencies = client.get("/api/competencies").json()["competencies"]
    assert len(competencies) == len(DOCUMENT["competencies"]) and competencies[0]["mastery_threshold"] == 80


def test_mine_is_not_a_path_id_and_needs_a_player(client, courses, guest):
    assert client.get("/api/paths/mine").status_code == 401
    assert client.get(f"/api/paths/{NETWORK}/progress").status_code == 401
    assert client.get("/api/competencies/mine").status_code == 401
    headers, _ = guest
    assert client.get("/api/paths/mine", headers=headers).json() == {"paths": []}


# --- progress --------------------------------------------------------------------------------


def test_a_new_learner_sees_only_the_first_modules_available(client, courses, guest):
    headers, _ = guest
    body = progress(client, headers)
    assert body["status"] == {"foundations": "available", "switching": "locked", "routing": "locked",
                              "services-security": "locked", "web-security": "locked",
                              "capstone": "locked"}
    assert body["enrolled"] is False and body["complete"] is False and body["passed_courses"] == 0
    assert body["next_course_id"] == "net-foundations"


def test_server_passes_unlock_modules_in_order_and_out_of_order_passes_wait(client, courses, guest):
    headers, _ = guest
    take_exam(client, headers, courses["net-ospf"])  # a course in a locked module: open, but no path credit yet
    body = progress(client, headers)
    assert body["status"]["routing"] == "locked" and body["passed_by"]["net-ospf"] == "server"

    for course_id in module_courses(NETWORK, "foundations"):
        take_exam(client, headers, courses[course_id])
    take_exam(client, headers, courses["net-switching"], wrong=2)  # 60%: not a pass
    body = progress(client, headers)
    assert body["status"]["foundations"] == "completed"
    assert body["status"]["switching"] == "available" and body["status"]["web-security"] == "available"
    assert body["passed_by"]["net-switching"] is None and body["next_course_id"] == "net-switching"
    assert body["passed_courses"] == 3 and body["verified_courses"] == 3


def test_a_self_reported_pass_unlocks_but_never_verifies_or_masters(client, courses, guest):
    headers, _ = guest
    import_passes(client, headers, courses, module_courses(NETWORK, "foundations"))
    body = progress(client, headers)
    assert body["status"]["foundations"] == "completed" and body["status"]["switching"] == "available"
    assert body["passed_by"]["net-addressing"] == "self_reported"
    assert body["verified_courses"] == 0
    subnetting = body["competency"]["subnetting"]
    assert subnetting["state"] == "in_progress" and subnetting["mastered_courses"] == 0
    assert subnetting["evidence"] == [{"course_id": "net-addressing", "best_percent": None, "imported_best_percent": 100,
                                       "meets_threshold": False}]


def test_completing_a_path_and_verifying_it(client, courses, guest):
    headers, _ = guest
    required = [c for m in _network(DOCUMENT)["modules"] if not m["optional"] for c in m["courses"]]
    import_passes(client, headers, courses, required[:1])
    for course_id in required[1:]:
        take_exam(client, headers, courses[course_id])
    body = progress(client, headers)
    assert body["complete"] is True and body["verified"] is False  # one pass is self-reported
    assert body["status"]["web-security"] == "available"  # optional modules never block completion
    assert body["next_course_id"] == "cyber-http"

    take_exam(client, headers, courses[required[0]])
    body = progress(client, headers)
    assert body["complete"] is True and body["verified"] is True
    assert body["verified_courses"] == body["required_courses"] == len(required)
    assert body["competency"]["routing"]["state"] == "mastered"


def test_a_new_course_version_takes_back_path_credit(client, courses, guest, monkeypatch):
    headers, _ = guest
    for course_id in module_courses(NETWORK, "foundations"):
        take_exam(client, headers, courses[course_id])
    assert progress(client, headers)["status"]["switching"] == "available"

    revised = {**courses, "net-addressing": {**courses["net-addressing"], "version": courses["net-addressing"]["version"] + 1}}
    monkeypatch.setattr(course_progress, "_courses", lambda: revised)
    body = progress(client, headers)
    assert body["status"]["foundations"] == "available" and body["status"]["switching"] == "locked"
    assert body["passed_by"]["net-addressing"] is None and body["competency"]["subnetting"]["state"] == "not_started"


def test_competency_mastery_uses_server_graded_scores(client, courses, guest):
    headers, _ = guest

    def states():
        listed = client.get("/api/competencies/mine", headers=headers).json()["competencies"]
        return {c["competency_id"]: c["state"] for c in listed}

    assert set(states().values()) == {"not_started"} and len(states()) == len(DOCUMENT["competencies"])
    take_exam(client, headers, courses["net-addressing"], wrong=2)
    assert states()["subnetting"] == "in_progress"
    take_exam(client, headers, courses["net-addressing"])
    assert states()["subnetting"] == "mastered"
    assert states()["ip-addressing"] == "in_progress"  # net-services is not passed yet


def test_mastery_uses_each_competency_threshold_not_the_pass_mark(client, courses, guest, monkeypatch):
    headers, _ = guest
    subnetting = paths.load_paths(str(CONTENT))["competencies"]["subnetting"]
    monkeypatch.setitem(subnetting, "masteryThreshold", 100)

    def subnetting_state():
        listed = client.get("/api/competencies/mine", headers=headers).json()["competencies"]
        return next(item for item in listed if item["competency_id"] == "subnetting")

    take_exam(client, headers, courses["net-addressing"], wrong=1)  # 80%: a course pass, below this threshold
    state = subnetting_state()
    assert state["state"] == "in_progress" and state["evidence"][0]["meets_threshold"] is False
    assert progress(client, headers)["passed_by"]["net-addressing"] == "server"
    take_exam(client, headers, courses["net-addressing"])
    assert subnetting_state()["state"] == "mastered"


# --- enrollment ------------------------------------------------------------------------------


def _audit(action):
    with session_scope() as db:
        return db.scalars(select(AuditEvent).where(AuditEvent.action == action)).all()


def test_enrollment_is_idempotent_listed_and_audited_once(client, courses, guest):
    headers, player = guest
    url = f"/api/paths/{NETWORK}/enrollment"
    first = client.post(url, headers=headers)
    assert first.status_code == 200 and first.json()["enrolled"] is True and first.json()["enrolled_version"] == 1
    again = client.post(url, headers=headers)
    assert again.json()["enrolled_at"] == first.json()["enrolled_at"]
    assert [(e.actor_id, e.target_id) for e in _audit("path.enrolled")] == [(player["id"], NETWORK)]

    client.post("/api/paths/data-analyst/enrollment", headers=headers)
    mine = client.get("/api/paths/mine", headers=headers).json()["paths"]
    assert [entry["path"]["id"] for entry in mine] == [NETWORK, "data-analyst"]
    assert mine[0]["next_course"]["id"] == "net-foundations" and mine[0]["complete"] is False
    assert mine[0]["next_course"]["path"] == courses["net-foundations"]["path"]

    assert client.delete(url, headers=headers).status_code == 204
    assert client.delete(url, headers=headers).status_code == 204
    assert len(_audit("path.left")) == 1
    assert [entry["path"]["id"] for entry in client.get("/api/paths/mine", headers=headers).json()["paths"]] == ["data-analyst"]
    assert progress(client, headers)["enrolled"] is False
    assert client.post("/api/paths/no-such-path/enrollment", headers=headers).status_code == 404


def test_a_racing_second_enrollment_returns_the_first(client, courses, guest, monkeypatch):
    headers, player = guest
    client.post(f"/api/paths/{NETWORK}/enrollment", headers=headers)
    with session_scope() as db:
        learner = db.get(Player, player["id"])
        real_get = db.get
        seen = []

        def get_once_missing(model, key, *args, **kwargs):
            # The racing request looked before the first one committed: it saw no enrollment.
            if model is PathEnrollment and not seen:
                seen.append(key)
                return None
            return real_get(model, key, *args, **kwargs)

        monkeypatch.setattr(db, "get", get_once_missing)
        result = paths.enroll(NETWORK, learner, db)
    assert seen and result.enrolled is True
    assert len(_audit("path.enrolled")) == 1


def test_enrollments_in_removed_paths_are_skipped(client, courses, guest, monkeypatch):
    headers, _ = guest
    client.post(f"/api/paths/{NETWORK}/enrollment", headers=headers)
    content = paths.load_paths(str(CONTENT))
    # A copy: the loaded document is cached and shared, so deleting from it would reorder it for later tests.
    trimmed = {**content, "paths": {pid: path for pid, path in content["paths"].items() if pid != NETWORK}}
    monkeypatch.setattr(paths, "_content", lambda: trimmed)
    assert client.get("/api/paths/mine", headers=headers).json() == {"paths": []}
    assert client.get(f"/api/paths/{NETWORK}/progress", headers=headers).status_code == 404


def test_enrollment_changes_are_rate_limited(client, courses, guest, monkeypatch):
    monkeypatch.setattr(paths.enrollment_budget, "per_subject", 2)
    headers, _ = guest
    url = f"/api/paths/{NETWORK}/enrollment"
    assert client.post(url, headers=headers).status_code == 200
    assert client.delete(url, headers=headers).status_code == 204
    blocked = client.post(url, headers=headers)
    assert blocked.status_code == 429 and blocked.json()["detail"] == "enrollment_rate_limited"

