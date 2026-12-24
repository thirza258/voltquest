"""HTTP adapter for global search (docs/API.md "Search")."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.dependencies import get_db
from app.schemas.search import SearchOut, SearchType, SuggestOut
from app.services import search as service

router = APIRouter(prefix="/search", tags=["search"])


@router.get("", response_model=SearchOut)
def search(
    q: str = Query(default="", max_length=200),
    type: list[SearchType] = Query(default=[]),  # noqa: A002 - the public query parameter is "type"
    difficulty: Literal["", "Fundamental", "Intermediate", "Advanced", "Expert"] = "",
    category: str = Query(default="", max_length=80),
    sort: Literal["relevance", "recent"] = "relevance",
    limit: int = Query(default=20, ge=1, le=service.MAX_LIMIT),
    offset: int = Query(default=0, ge=0, le=service.MAX_OFFSET),
    db: Session = Depends(get_db),
):
    return service.search(q=q, types=list(dict.fromkeys(type)), difficulty=difficulty, category=category, sort=sort,
                          limit=limit, offset=offset, db=db)


@router.get("/suggest", response_model=SuggestOut)
def suggest(q: str = Query(default="", max_length=200)):
    return service.suggest(q)
