"""HTTP adapter for server-side course progress (docs/API.md "Course progress")."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_player, get_db
from app.db.models import Player
from app.schemas.course_progress import (
    CourseProgressListOut,
    CourseProgressOut,
    ExamAttemptIn,
    ExamAttemptOut,
    ImportIn,
    ImportOut,
    ReadsIn,
)
from app.services import course_progress as service

router = APIRouter(prefix="/course-progress", tags=["course-progress"])


@router.get("", response_model=CourseProgressListOut)
def list_progress(player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    return service.list_progress(player, db)


@router.post("/import", response_model=ImportOut)
def import_progress(body: ImportIn, player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    return service.import_browser_progress(body, player, db)


@router.put("/{course_id}", response_model=CourseProgressOut)
def set_reads(course_id: str, body: ReadsIn, player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    return service.set_reads(course_id, body, player, db)


@router.post("/{course_id}/attempts", response_model=ExamAttemptOut)
def record_attempt(course_id: str, body: ExamAttemptIn, player: Player = Depends(get_current_player),
                   db: Session = Depends(get_db)):
    return service.record_attempt(course_id, body, player, db)
