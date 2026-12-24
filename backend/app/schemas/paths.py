"""Learning path and competency contracts (docs/API.md "Learning paths and competencies")."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

Difficulty = Literal["Fundamental", "Intermediate", "Advanced", "Expert"]
PassSource = Literal["server", "self_reported"]


class CourseRefOut(BaseModel):
    id: str
    title: str
    track: str
    path: str
    difficulty: str | None
    minutes: int
    lessons: int


class CompetencyOut(BaseModel):
    id: str
    title: str
    description: str
    difficulty: str
    required_skills: list[str]
    assessment_criteria: str
    mastery_threshold: int
    courses: list[CourseRefOut]


class CompetencyListOut(BaseModel):
    competencies: list[CompetencyOut]


class PathSummaryOut(BaseModel):
    id: str
    version: int
    title: str
    category: str
    summary: str
    difficulty_from: Difficulty
    difficulty_to: Difficulty
    estimated_minutes: int
    optional_minutes: int
    module_count: int
    course_count: int
    optional_course_count: int


class PathListOut(BaseModel):
    paths: list[PathSummaryOut]


class ModuleOut(BaseModel):
    id: str
    title: str
    summary: str
    optional: bool
    requires: list[str]
    courses: list[CourseRefOut]


class PathRefOut(BaseModel):
    id: str
    title: str


class PathOut(PathSummaryOut):
    introduction: str
    objectives: list[str]
    modules: list[ModuleOut]
    next_steps: list[PathRefOut]
    competencies: list[CompetencyOut]


class CourseStatusOut(BaseModel):
    course_id: str
    passed_by: PassSource | None
    best_percent: int | None
    imported_best_percent: int | None
    read: int
    lessons: int


class ModuleStatusOut(BaseModel):
    module_id: str
    status: Literal["completed", "available", "locked"]
    passed: int
    total: int


class CompetencyEvidenceOut(BaseModel):
    course_id: str
    best_percent: int | None
    imported_best_percent: int | None
    meets_threshold: bool


class CompetencyStatusOut(BaseModel):
    competency_id: str
    state: Literal["not_started", "in_progress", "mastered"]
    mastered_courses: int
    total_courses: int
    evidence: list[CompetencyEvidenceOut]


class CompetencyProgressListOut(BaseModel):
    competencies: list[CompetencyStatusOut]


class PathProgressOut(BaseModel):
    path_id: str
    path_version: int
    enrolled: bool
    enrolled_version: int | None
    enrolled_at: str | None
    complete: bool
    verified: bool
    required_courses: int
    passed_courses: int
    verified_courses: int
    next_course_id: str | None
    modules: list[ModuleStatusOut]
    courses: list[CourseStatusOut]
    competencies: list[CompetencyStatusOut]


class MyPathOut(BaseModel):
    path: PathSummaryOut
    enrolled_version: int
    enrolled_at: str
    complete: bool
    verified: bool
    required_courses: int
    passed_courses: int
    next_course: CourseRefOut | None


class MyPathsOut(BaseModel):
    paths: list[MyPathOut]
