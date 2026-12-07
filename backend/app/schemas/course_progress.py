"""Course progress contracts: lesson reads, server-graded exam attempts and a one-time browser import."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

LessonId = Annotated[str, StringConstraints(min_length=1, max_length=80, strict=True)]
ShortId = Annotated[str, StringConstraints(min_length=1, max_length=100, strict=True)]
CourseId = Annotated[str, StringConstraints(min_length=1, max_length=80, pattern=r"^[a-z0-9-]+$", strict=True)]
Percent = Annotated[int, Field(ge=0, le=100, multiple_of=20, strict=True)]


class ReadsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    course_version: int = Field(ge=1, le=100000, strict=True)
    read: list[LessonId] = Field(max_length=100)


class ExamAttemptIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    course_version: int = Field(ge=1, le=100000, strict=True)
    answers: dict[ShortId, ShortId] = Field(min_length=5, max_length=5)


class ImportedEntry(BaseModel):
    """One course from the browser's ``vq.courses.v1`` record, as the browser stored it."""

    model_config = ConfigDict(extra="ignore")

    version: int = Field(ge=1, le=100000, strict=True)
    read: list[LessonId] = Field(default_factory=list, max_length=100)
    attempts: int = Field(default=0, ge=0, le=100000, strict=True)
    bestPercent: Percent | None = None


class ImportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entries: dict[CourseId, ImportedEntry] = Field(max_length=1000)


class CourseProgressOut(BaseModel):
    course_id: str
    course_version: int
    read: list[str]
    attempts: int
    best_percent: int | None
    last_percent: int | None
    passed: bool
    imported_attempts: int
    imported_best_percent: int | None
    updated_at: str


class CourseProgressListOut(BaseModel):
    progress: list[CourseProgressOut]


class ExamAttemptOut(BaseModel):
    percent: int
    passed: bool
    progress: CourseProgressOut


class ImportOut(BaseModel):
    imported: int
    skipped: list[str]
    progress: list[CourseProgressOut]
