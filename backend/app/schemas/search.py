"""Global search contracts (docs/API.md "Search")."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

SearchType = Literal["path", "course", "topic", "tutorial", "level", "project", "thread"]


class CategoryRef(BaseModel):
    id: str
    label: str


class SearchResultOut(BaseModel):
    type: SearchType
    id: str
    title: str
    summary: str
    url: str
    category: CategoryRef | None
    difficulty: str | None
    date: str | None


class FacetOut(BaseModel):
    id: str
    label: str
    count: int


class SearchFacetsOut(BaseModel):
    types: list[FacetOut]
    difficulties: list[FacetOut]
    categories: list[FacetOut]


class SearchOut(BaseModel):
    query: str
    terms: list[str]
    total: int
    offset: int
    limit: int
    results: list[SearchResultOut]
    facets: SearchFacetsOut
    recommendations: list[SearchResultOut]


class SuggestionOut(BaseModel):
    type: SearchType
    title: str
    url: str


class SuggestOut(BaseModel):
    suggestions: list[SuggestionOut]
