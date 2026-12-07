"""Server-side course progress (PRD VQ-005): lesson reads and server-graded exam attempts.

Courses come from the catalogue (``services/catalog.py``). Progress belongs to one course version:
when a course's version changes, its stored reads and scores reset, as they do in the browser
(``frontend/src/features/courses/progress.js``). Attempt rows are kept as history.

Exam scores here are graded on the server from the submitted answers. Browser history uploaded by
``import_browser_progress`` was graded in the browser; it is stored apart (``imported_*``) and never
counts as a server-graded pass.
"""

from __future__ import annotations

from datetime import timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import CourseExamAttempt, CourseProgress, Player, utcnow
from app.domain.errors import Conflict, InvalidInput, NotFound
from app.schemas.course_progress import (
    CourseProgressListOut,
    CourseProgressOut,
    ExamAttemptIn,
    ExamAttemptOut,
    ImportIn,
    ImportOut,
    ReadsIn,
)
from app.services import audit
from app.services.catalog import catalog_courses, course_lesson_ids, grade_exam, valid_exam
from app.services.rate_limits import SharedBudget

PASS_PERCENT = 80
exam_budget = SharedBudget("course-exam", per_subject=30, overall=3000, window_seconds=600, error="exam_rate_limited")
import_budget = SharedBudget("course-import", per_subject=10, overall=1000, window_seconds=3600, error="import_rate_limited")


def _courses() -> dict:
    return catalog_courses(str(get_settings().content_path))


def _course(course_id: str) -> dict:
    course = _courses().get(course_id)
    if course is None:
        raise NotFound("Course not found")
    return course


def _current_version(course: dict, version: int) -> None:
    if version != course["version"]:
        raise Conflict("The course has changed. Reload to continue with its current version.")


def _ordered_reads(course: dict, read) -> list[str]:
    wanted = set(read)
    return [lesson_id for lesson_id in course_lesson_ids(course) if lesson_id in wanted]


def payload(row: CourseProgress) -> CourseProgressOut:
    updated = row.updated_at if row.updated_at.tzinfo else row.updated_at.replace(tzinfo=timezone.utc)
    return CourseProgressOut(
        course_id=row.course_id, course_version=row.course_version, read=list(row.read_lessons or []),
        attempts=row.attempts, best_percent=row.best_percent, last_percent=row.last_percent,
        passed=(row.best_percent or 0) >= PASS_PERCENT, imported_attempts=row.imported_attempts,
        imported_best_percent=row.imported_best_percent, updated_at=updated.isoformat(),
    )


def _entry(db: Session, player: Player, course: dict) -> CourseProgress:
    """The player's row for ``course`` at its current version, reset or created as needed."""
    row = db.get(CourseProgress, (player.id, course["id"]))
    if row is None:
        row = CourseProgress(player_id=player.id, course_id=course["id"], course_version=course["version"],
                             read_lessons=[], attempts=0, imported_attempts=0, updated_at=utcnow())
        db.add(row)
    elif row.course_version != course["version"]:
        row.course_version = course["version"]
        row.read_lessons, row.attempts, row.best_percent, row.last_percent = [], 0, None, None
        row.imported_attempts, row.imported_best_percent = 0, None
    return row


def current_rows(player: Player, db: Session) -> dict[str, CourseProgress]:
    """``{course_id: row}`` for the player's progress at each course's current version.

    Rows from an older course version are left out: their reads and scores no longer count. Every
    reader of course progress (this module, learning paths, competencies) goes through here.
    """
    courses = _courses()
    rows = db.scalars(select(CourseProgress).where(CourseProgress.player_id == player.id).order_by(CourseProgress.course_id))
    return {row.course_id: row for row in rows
            if row.course_id in courses and courses[row.course_id]["version"] == row.course_version}


def list_progress(player: Player, db: Session) -> CourseProgressListOut:
    """Every course the player has progress in, at the course's current version."""
    return CourseProgressListOut(progress=[payload(row) for row in current_rows(player, db).values()])


def set_reads(course_id: str, body: ReadsIn, player: Player, db: Session) -> CourseProgressOut:
    """Replace the set of lessons marked as read (the learner can also unmark one)."""
    course = _course(course_id)
    _current_version(course, body.course_version)
    unknown = set(body.read) - set(course_lesson_ids(course))
    if unknown:
        raise InvalidInput("A lesson id does not belong to this course.")
    row = _entry(db, player, course)
    row.read_lessons = _ordered_reads(course, body.read)
    row.updated_at = utcnow()
    db.commit()
    return payload(row)


def record_attempt(course_id: str, body: ExamAttemptIn, player: Player, db: Session) -> ExamAttemptOut:
    """Grade one exam attempt on the server and add it to the player's progress."""
    exam_budget.spend(db, player.id)
    course = _course(course_id)
    if not valid_exam(course.get("exam")):
        raise NotFound("This course has no gradable exam")
    _current_version(course, body.course_version)
    percent = grade_exam(course, body.answers)
    passed = percent >= PASS_PERCENT
    row = _entry(db, player, course)
    row.attempts += 1
    row.last_percent = percent
    row.best_percent = max(row.best_percent or 0, percent)
    row.updated_at = utcnow()
    db.add(CourseExamAttempt(player_id=player.id, course_id=course["id"], course_version=course["version"],
                             percent=percent, passed=passed))
    db.commit()
    return ExamAttemptOut(percent=percent, passed=passed, progress=payload(row))


def import_browser_progress(body: ImportIn, player: Player, db: Session) -> ImportOut:
    """Merge the browser's ``vq.courses.v1`` record: reads are combined, scores kept as self-reported.

    Entries for unknown courses or other course versions are skipped and listed. Importing the same
    record again changes nothing.
    """
    import_budget.spend(db, player.id)
    courses = _courses()
    imported, skipped, rows = 0, [], []
    for course_id, entry in sorted(body.entries.items()):
        course = courses.get(course_id)
        if course is None or entry.version != course["version"]:
            skipped.append(course_id)
            continue
        row = _entry(db, player, course)
        row.read_lessons = _ordered_reads(course, [*(row.read_lessons or []), *entry.read])
        row.imported_attempts = max(row.imported_attempts, entry.attempts)
        if entry.bestPercent is not None and entry.attempts > 0:
            row.imported_best_percent = max(row.imported_best_percent or 0, entry.bestPercent)
        row.updated_at = utcnow()
        imported += 1
        rows.append(row)
    if imported:
        audit.record(db, "progress.imported", actor_id=player.id, target_type="player", target_id=player.id,
                     detail={"courses": imported, "skipped": len(skipped)})
    db.commit()
    return ImportOut(imported=imported, skipped=skipped, progress=[payload(row) for row in rows])
