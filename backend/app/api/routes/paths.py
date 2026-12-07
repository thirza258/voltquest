"""HTTP adapter for learning paths and competencies (docs/API.md "Learning paths and competencies")."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_player, get_db
from app.db.models import Player
from app.schemas.paths import (
    CompetencyListOut,
    CompetencyProgressListOut,
    MyPathsOut,
    PathListOut,
    PathOut,
    PathProgressOut,
)
from app.services import paths as service

router = APIRouter(prefix="/paths", tags=["paths"])
competencies_router = APIRouter(prefix="/competencies", tags=["paths"])


@router.get("", response_model=PathListOut)
def list_paths():
    return service.list_paths()


# Declared before "/{path_id}" so that "mine" is never read as a path id.
@router.get("/mine", response_model=MyPathsOut)
def my_paths(player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    return service.my_paths(player, db)


@router.get("/{path_id}", response_model=PathOut)
def get_path(path_id: str):
    return service.get_path(path_id)


@router.get("/{path_id}/progress", response_model=PathProgressOut)
def path_progress(path_id: str, player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    return service.path_progress(path_id, player, db)


@router.post("/{path_id}/enrollment", response_model=PathProgressOut)
def enroll(path_id: str, player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    return service.enroll(path_id, player, db)


@router.delete("/{path_id}/enrollment", status_code=204)
def leave(path_id: str, player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    service.leave(path_id, player, db)
    return Response(status_code=204)


@competencies_router.get("", response_model=CompetencyListOut)
def list_competencies():
    return service.list_competencies()


@competencies_router.get("/mine", response_model=CompetencyProgressListOut)
def my_competencies(player: Player = Depends(get_current_player), db: Session = Depends(get_db)):
    return service.competency_progress(player, db)
