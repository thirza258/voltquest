"""Learning paths and competencies (PRD VQ-003, VQ-004, VQ-006, VQ-007) over catalogue courses.

``content/paths.json`` defines the paths and competencies; courses come from the catalogue
(``services/catalog.py``). A path orders existing courses into modules and decides what counts as
done. Course pages stay open to everyone: a locked module is a statement about path credit, not
about course access.

Rules (docs/CONTRACTS.md §35):

* A course is *passed* when its best exam score at the current course version is at least 80%. The
  pass is ``"server"`` when an exam was graded here, and ``"self_reported"`` when it comes only from
  browser history imported once (``course_progress.import_browser_progress``).
* A module is ``completed`` when every course in it is passed (either source) and every module it
  requires is completed; ``available`` when every module it requires is completed; otherwise
  ``locked``. Passing a course in a locked module does not complete the module.
* A path is *complete* when every non-optional module is completed, and *verified* when, in
  addition, every course in those modules has a server-graded pass.
* A competency is *mastered* when every related course has a server-graded best score at or above
  the competency's mastery threshold; self-reported scores never count. ``in_progress`` means the
  learner has read a lesson or taken an exam in a related course. ``requiredSkills`` lists the
  competencies to study first; it is advice and does not gate mastery.
* Status is computed on every read and never stored. A course version change resets that course's
  pass, so module and path status can move back, as a course pass does.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import timezone
from functools import lru_cache
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import CourseProgress, PathEnrollment, Player, utcnow
from app.domain.errors import NotFound
from app.schemas.paths import (
    CompetencyEvidenceOut,
    CompetencyListOut,
    CompetencyOut,
    CompetencyProgressListOut,
    CompetencyStatusOut,
    CourseRefOut,
    CourseStatusOut,
    ModuleOut,
    ModuleStatusOut,
    MyPathOut,
    MyPathsOut,
    PathListOut,
    PathOut,
    PathProgressOut,
    PathRefOut,
    PathSummaryOut,
)
from app.services import audit
from app.services.catalog import catalog_courses, course_lesson_ids, difficulty_level, valid_exam
from app.services.course_progress import PASS_PERCENT, current_rows
from app.services.rate_limits import SharedBudget

log = logging.getLogger(__name__)

PATHS_FILE = "paths.json"
SLUG = re.compile(r"^[a-z0-9-]{1,80}$")
LEVEL_LABELS = {1: "Fundamental", 2: "Intermediate", 3: "Advanced", 4: "Expert"}
COMPETENCY_DIFFICULTIES = ("Fundamental", "Intermediate", "Advanced", "Expert")
EMPTY = {"paths": {}, "competencies": {}}

enrollment_budget = SharedBudget("path-enrollment", per_subject=30, overall=3000, window_seconds=600,
                                 error="enrollment_rate_limited")


# ---------------------------------------------------------------------------------------------
# Content: loading and validation


def _text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _id_list(value) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def _cycle(graph: dict[str, list[str]]) -> str | None:
    """A node on a cycle of ``graph`` (id -> ids it depends on), or None."""
    state: dict[str, int] = {}

    def visit(node: str) -> str | None:
        state[node] = 1
        for nxt in graph.get(node, []):
            if state.get(nxt) == 1:
                return nxt
            if nxt in graph and nxt not in state and (found := visit(nxt)):
                return found
        state[node] = 2
        return None

    for node in graph:
        if node not in state and (found := visit(node)):
            return found
    return None


def _validate_competencies(items, courses: dict, errors: list[str]) -> set[str]:
    if not isinstance(items, list):
        errors.append("competencies must be a list")
        return set()
    ids: set[str] = set()
    skills: dict[str, list[str]] = {}
    for item in items:
        cid = item.get("id") if isinstance(item, dict) else None
        if not isinstance(cid, str) or not SLUG.match(cid):
            errors.append(f"competency {cid!r}: id must be a lowercase slug")
            continue
        where = f"competency {cid}"
        if cid in ids:
            errors.append(f"{where}: duplicate id")
        ids.add(cid)
        for key in ("title", "description", "assessmentCriteria"):
            if not _text(item.get(key)):
                errors.append(f"{where}: {key} is required")
        if item.get("difficulty") not in COMPETENCY_DIFFICULTIES:
            errors.append(f"{where}: difficulty must be one of {', '.join(COMPETENCY_DIFFICULTIES)}")
        threshold = item.get("masteryThreshold")
        if type(threshold) is not int or not 1 <= threshold <= 100:
            errors.append(f"{where}: masteryThreshold must be an integer from 1 to 100")
        related = item.get("courses")
        if not _id_list(related) or not related:
            errors.append(f"{where}: courses must be a non-empty list of course ids")
        else:
            if len(set(related)) != len(related):
                errors.append(f"{where}: a course is listed twice")
            for course_id in related:
                if course_id not in courses:
                    errors.append(f"{where}: unknown course {course_id}")
                elif not valid_exam(courses[course_id].get("exam")):
                    errors.append(f"{where}: course {course_id} has no gradable exam")
        required = item.get("requiredSkills")
        if not _id_list(required):
            errors.append(f"{where}: requiredSkills must be a list of competency ids")
            required = []
        skills[cid] = list(required)
    for cid, required in skills.items():
        for other in required:
            if other == cid or other not in ids:
                errors.append(f"competency {cid}: requiredSkills names {other!r}, which is not another competency")
    if (node := _cycle(skills)) is not None:
        errors.append(f"competency {node}: requiredSkills form a cycle")
    return ids


def _validate_module(module, where: str, earlier: dict, path_courses: dict, courses: dict, errors: list[str]) -> None:
    for key in ("title", "summary"):
        if not _text(module.get(key)):
            errors.append(f"{where}: {key} is required")
    if not isinstance(module.get("optional"), bool):
        errors.append(f"{where}: optional must be true or false")
    requires = module.get("requires")
    if not _id_list(requires):
        errors.append(f"{where}: requires must be a list of module ids")
        requires = []
    reach = set()
    for other in requires:
        if other not in earlier:
            errors.append(f"{where}: requires {other!r}, which is not an earlier module of this path")
            continue
        if not module.get("optional") and earlier[other]["optional"]:
            errors.append(f"{where}: a required module cannot require the optional module {other}")
        reach |= earlier[other]["reach"] | {other}
    listed = module.get("courses")
    if not _id_list(listed) or not listed:
        errors.append(f"{where}: courses must be a non-empty list of course ids")
        listed = []
    for course_id in listed:
        if course_id not in courses:
            errors.append(f"{where}: unknown course {course_id}")
        elif course_id in path_courses:
            errors.append(f"{where}: course {course_id} is already in module {path_courses[course_id]}")
        path_courses[course_id] = module["id"]
    allowed = set(listed) | {course for other in reach for course in earlier[other]["courses"]}
    for course_id in listed:
        for needed in (courses.get(course_id) or {}).get("prerequisites") or []:
            if needed not in allowed:
                errors.append(f"{where}: course {course_id} needs {needed}, which is not in this module "
                              "or a module it requires")
    earlier[module["id"]] = {"optional": bool(module.get("optional")), "reach": reach, "courses": list(listed)}


def _validate_paths(items, courses: dict, errors: list[str]) -> None:
    if not isinstance(items, list) or not items:
        errors.append("paths must be a non-empty list")
        return
    ids = [item.get("id") for item in items if isinstance(item, dict)]
    seen: set[str] = set()
    for item in items:
        pid = item.get("id") if isinstance(item, dict) else None
        if not isinstance(pid, str) or not SLUG.match(pid):
            errors.append(f"path {pid!r}: id must be a lowercase slug")
            continue
        where = f"path {pid}"
        if pid in seen:
            errors.append(f"{where}: duplicate id")
        seen.add(pid)
        if type(item.get("version")) is not int or item["version"] < 1:
            errors.append(f"{where}: version must be a positive integer")
        for key in ("title", "category", "summary", "introduction"):
            if not _text(item.get(key)):
                errors.append(f"{where}: {key} is required")
        objectives = item.get("objectives")
        if not isinstance(objectives, list) or not objectives or not all(_text(o) for o in objectives):
            errors.append(f"{where}: objectives must be a non-empty list of text")
        next_steps = item.get("nextSteps")
        if not _id_list(next_steps):
            errors.append(f"{where}: nextSteps must be a list of path ids")
        else:
            for other in next_steps:
                if other == pid or other not in ids:
                    errors.append(f"{where}: nextSteps names {other!r}, which is not another path")
        modules = item.get("modules")
        if not isinstance(modules, list) or not modules:
            errors.append(f"{where}: modules must be a non-empty list")
            continue
        earlier: dict[str, dict] = {}
        path_courses: dict[str, str] = {}
        for module in modules:
            mid = module.get("id") if isinstance(module, dict) else None
            if not isinstance(mid, str) or not SLUG.match(mid):
                errors.append(f"{where}: module {mid!r}: id must be a lowercase slug")
                continue
            if mid in earlier:
                errors.append(f"{where}: module {mid}: duplicate id")
                continue
            _validate_module(module, f"{where}: module {mid}", earlier, path_courses, courses, errors)
        if earlier and all(entry["optional"] for entry in earlier.values()):
            errors.append(f"{where}: at least one module must be required")
        for course_id in path_courses:
            if course_id in courses and not valid_exam(courses[course_id].get("exam")):
                errors.append(f"{where}: course {course_id} has no gradable exam, so it can never be passed")


def validate(document, courses: dict) -> list[str]:
    """Every problem with a ``paths.json`` document against the course catalogue; empty when valid."""
    if not isinstance(document, dict):
        return ["paths.json must be an object"]
    errors: list[str] = []
    _validate_competencies(document.get("competencies"), courses, errors)
    _validate_paths(document.get("paths"), courses, errors)
    return errors


@lru_cache(maxsize=4)
def load_paths(content_path: str) -> dict:
    """``{"paths": {id: path}, "competencies": {id: competency}}`` in content order.

    A missing file serves no paths. A document with any problem is refused as a whole and logged, so
    a broken reference can never produce a path that cannot be completed; ``tests/test_paths.py``
    keeps the shipped document valid.
    """
    file = Path(content_path) / PATHS_FILE
    if not file.exists():
        return EMPTY
    try:
        document = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        log.warning("paths: %s is not readable JSON - no learning paths served", file)
        return EMPTY
    errors = validate(document, catalog_courses(content_path))
    if errors:
        log.warning("paths: %s has %d problem(s) - no learning paths served: %s", file, len(errors), "; ".join(errors[:5]))
        return EMPTY
    return {"paths": {path["id"]: path for path in document["paths"]},
            "competencies": {item["id"]: item for item in document["competencies"]}}


def clear_cache() -> None:
    load_paths.cache_clear()


# ---------------------------------------------------------------------------------------------
# Definitions (public)


def _content_path() -> str:
    return str(get_settings().content_path)


def _content() -> dict:
    return load_paths(_content_path())


def _courses() -> dict:
    return catalog_courses(_content_path())


def _path(path_id: str) -> dict:
    path = _content()["paths"].get(path_id)
    if path is None:
        raise NotFound("Learning path not found")
    return path


def _required(path: dict) -> list[str]:
    return [course for module in path["modules"] if not module["optional"] for course in module["courses"]]


def _optional(path: dict) -> list[str]:
    return [course for module in path["modules"] if module["optional"] for course in module["courses"]]


def _course_ref(course: dict) -> CourseRefOut:
    return CourseRefOut(id=course["id"], title=course["title"], track=course["track"], path=course["path"],
                        difficulty=course.get("difficulty"), minutes=course.get("minutes") or 0,
                        lessons=len(course_lesson_ids(course)))


def _summary(path: dict, courses: dict) -> PathSummaryOut:
    required, optional = _required(path), _optional(path)
    levels = [difficulty_level(courses[course]) for course in required]
    return PathSummaryOut(
        id=path["id"], version=path["version"], title=path["title"], category=path["category"], summary=path["summary"],
        difficulty_from=LEVEL_LABELS[min(levels)], difficulty_to=LEVEL_LABELS[max(levels)],
        estimated_minutes=sum(courses[course].get("minutes") or 0 for course in required),
        optional_minutes=sum(courses[course].get("minutes") or 0 for course in optional),
        module_count=len(path["modules"]), course_count=len(required), optional_course_count=len(optional),
    )


def _competency(item: dict, courses: dict) -> CompetencyOut:
    return CompetencyOut(
        id=item["id"], title=item["title"], description=item["description"], difficulty=item["difficulty"],
        required_skills=list(item["requiredSkills"]), assessment_criteria=item["assessmentCriteria"],
        mastery_threshold=item["masteryThreshold"], courses=[_course_ref(courses[c]) for c in item["courses"]],
    )


def _path_competencies(path: dict) -> list[dict]:
    """Competencies with at least one course in ``path``, in content order."""
    in_path = set(_required(path)) | set(_optional(path))
    return [item for item in _content()["competencies"].values() if in_path & set(item["courses"])]


def list_paths() -> PathListOut:
    courses = _courses()
    return PathListOut(paths=[_summary(path, courses) for path in _content()["paths"].values()])


def get_path(path_id: str) -> PathOut:
    path, courses, paths = _path(path_id), _courses(), _content()["paths"]
    return PathOut(
        **_summary(path, courses).model_dump(),
        introduction=path["introduction"], objectives=list(path["objectives"]),
        modules=[ModuleOut(id=m["id"], title=m["title"], summary=m["summary"], optional=m["optional"],
                           requires=list(m["requires"]), courses=[_course_ref(courses[c]) for c in m["courses"]])
                 for m in path["modules"]],
        next_steps=[PathRefOut(id=other, title=paths[other]["title"]) for other in path["nextSteps"]],
        competencies=[_competency(item, courses) for item in _path_competencies(path)],
    )


def list_competencies() -> CompetencyListOut:
    courses = _courses()
    return CompetencyListOut(competencies=[_competency(item, courses) for item in _content()["competencies"].values()])


# ---------------------------------------------------------------------------------------------
# Progress (per player, computed on every read)


def _passed_by(row: CourseProgress | None) -> str | None:
    if row is None:
        return None
    if (row.best_percent or 0) >= PASS_PERCENT:
        return "server"
    if (row.imported_best_percent or 0) >= PASS_PERCENT:
        return "self_reported"
    return None


def _module_statuses(path: dict, rows: dict) -> dict[str, str]:
    """Module id -> status. ``requires`` only names earlier modules, so one pass in order is enough."""
    status: dict[str, str] = {}
    for module in path["modules"]:
        unlocked = all(status[other] == "completed" for other in module["requires"])
        passed = all(_passed_by(rows.get(course)) for course in module["courses"])
        status[module["id"]] = "completed" if unlocked and passed else "available" if unlocked else "locked"
    return status


def _competency_status(item: dict, rows: dict) -> CompetencyStatusOut:
    threshold = item["masteryThreshold"]
    evidence = []
    for course_id in item["courses"]:
        row = rows.get(course_id)
        best = row.best_percent if row else None
        evidence.append(CompetencyEvidenceOut(course_id=course_id, best_percent=best,
                                              imported_best_percent=row.imported_best_percent if row else None,
                                              meets_threshold=best is not None and best >= threshold))
    mastered = sum(entry.meets_threshold for entry in evidence)
    started = any(row and (row.read_lessons or row.attempts or row.imported_attempts)
                  for row in (rows.get(course_id) for course_id in item["courses"]))
    state = "mastered" if mastered == len(evidence) else "in_progress" if started else "not_started"
    return CompetencyStatusOut(competency_id=item["id"], state=state, mastered_courses=mastered,
                               total_courses=len(evidence), evidence=evidence)


def _iso(moment) -> str:
    return (moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)).isoformat()


def _progress(path: dict, rows: dict, enrollment: PathEnrollment | None, courses: dict) -> PathProgressOut:
    status = _module_statuses(path, rows)
    required = _required(path)
    complete = all(status[m["id"]] == "completed" for m in path["modules"] if not m["optional"])
    passed = [course for course in required if _passed_by(rows.get(course))]
    verified = [course for course in required if _passed_by(rows.get(course)) == "server"]
    next_course = None
    for optional in (False, True):
        candidates = [course for m in path["modules"] if m["optional"] is optional and status[m["id"]] == "available"
                      for course in m["courses"] if not _passed_by(rows.get(course))]
        if candidates:
            next_course = candidates[0]
            break
    course_status = []
    for module in path["modules"]:
        for course_id in module["courses"]:
            row = rows.get(course_id)
            course_status.append(CourseStatusOut(
                course_id=course_id, passed_by=_passed_by(row), best_percent=row.best_percent if row else None,
                imported_best_percent=row.imported_best_percent if row else None,
                read=len(row.read_lessons or []) if row else 0, lessons=len(course_lesson_ids(courses[course_id]))))
    return PathProgressOut(
        path_id=path["id"], path_version=path["version"], enrolled=enrollment is not None,
        enrolled_version=enrollment.path_version if enrollment else None,
        enrolled_at=_iso(enrollment.enrolled_at) if enrollment else None,
        complete=complete, verified=complete and len(verified) == len(required),
        required_courses=len(required), passed_courses=len(passed), verified_courses=len(verified),
        next_course_id=next_course,
        modules=[ModuleStatusOut(module_id=m["id"], status=status[m["id"]],
                                 passed=sum(bool(_passed_by(rows.get(c))) for c in m["courses"]), total=len(m["courses"]))
                 for m in path["modules"]],
        courses=course_status,
        competencies=[_competency_status(item, rows) for item in _path_competencies(path)],
    )


def path_progress(path_id: str, player: Player, db: Session) -> PathProgressOut:
    path = _path(path_id)
    return _progress(path, current_rows(player, db), db.get(PathEnrollment, (player.id, path_id)), _courses())


def enroll(path_id: str, player: Player, db: Session) -> PathProgressOut:
    """Follow a path. Enrolling again keeps the first enrollment date and records the current version."""
    enrollment_budget.spend(db, player.id)
    path = _path(path_id)
    enrollment = db.get(PathEnrollment, (player.id, path_id))
    if enrollment is None:
        enrollment = PathEnrollment(player_id=player.id, path_id=path_id, path_version=path["version"], enrolled_at=utcnow())
        db.add(enrollment)
        audit.record(db, "path.enrolled", actor_id=player.id, target_type="path", target_id=path_id,
                     detail={"version": path["version"]})
    else:
        enrollment.path_version = path["version"]
    try:
        db.commit()
    except IntegrityError:
        # Another request (a second tab, a retry) enrolled first; its row and audit event stand.
        db.rollback()
        enrollment = db.get(PathEnrollment, (player.id, path_id))
    return _progress(path, current_rows(player, db), enrollment, _courses())


def leave(path_id: str, player: Player, db: Session) -> None:
    """Stop following a path. Course progress is untouched; enrolling again starts from it."""
    enrollment_budget.spend(db, player.id)
    _path(path_id)
    removed = db.execute(delete(PathEnrollment).where(PathEnrollment.player_id == player.id,
                                                      PathEnrollment.path_id == path_id)).rowcount
    if removed:  # a concurrent second request deletes nothing and records nothing
        audit.record(db, "path.left", actor_id=player.id, target_type="path", target_id=path_id)
    db.commit()


def my_paths(player: Player, db: Session) -> MyPathsOut:
    """The paths the player follows, in enrollment order. Enrollments in removed paths are skipped."""
    paths, courses = _content()["paths"], _courses()
    enrollments = db.scalars(select(PathEnrollment).where(PathEnrollment.player_id == player.id)
                             .order_by(PathEnrollment.enrolled_at, PathEnrollment.path_id))
    rows = current_rows(player, db)
    out = []
    for enrollment in enrollments:
        path = paths.get(enrollment.path_id)
        if path is None:
            continue
        progress = _progress(path, rows, enrollment, courses)
        out.append(MyPathOut(path=_summary(path, courses), enrolled_version=enrollment.path_version,
                             enrolled_at=progress.enrolled_at, complete=progress.complete, verified=progress.verified,
                             required_courses=progress.required_courses, passed_courses=progress.passed_courses,
                             next_course=_course_ref(courses[progress.next_course_id]) if progress.next_course_id else None))
    return MyPathsOut(paths=out)


def competency_progress(player: Player, db: Session) -> CompetencyProgressListOut:
    rows = current_rows(player, db)
    return CompetencyProgressListOut(competencies=[_competency_status(item, rows)
                                                   for item in _content()["competencies"].values()])

