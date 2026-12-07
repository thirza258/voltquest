"""SQLAlchemy models (see docs/API.md "Models")."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .base import Base


def new_id() -> str:
    """Fresh UUID4 string primary key."""
    return str(uuid.uuid4())


def utcnow() -> datetime:
    """Timezone-aware current UTC time."""
    return datetime.now(timezone.utc)


class Player(Base):
    """A campaign player — anonymous (guest) until credentials are claimed."""

    __tablename__ = "players"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    display_name: Mapped[str] = mapped_column(String(48), nullable=False)
    username: Mapped[str | None] = mapped_column(String(24), unique=True, nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String(200), nullable=True)
    xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    settings: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    #: Embedded in every token; raising it signs the player out everywhere (revocation).
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    progress: Mapped[list["Progress"]] = relationship(
        back_populates="player", cascade="all, delete-orphan", lazy="selectin"
    )
    projects: Mapped[list["Project"]] = relationship(
        back_populates="owner", cascade="all, delete-orphan", lazy="selectin"
    )
    # Lazily loaded on purpose: unlike progress/projects these are not needed on every auth'd call.
    discussion_threads: Mapped[list["DiscussionThread"]] = relationship(
        back_populates="author", cascade="all, delete-orphan"
    )
    discussion_posts: Mapped[list["DiscussionPost"]] = relationship(
        back_populates="author", cascade="all, delete-orphan"
    )


class Progress(Base):
    """Per-level progress for one player."""

    __tablename__ = "progress"
    __table_args__ = (UniqueConstraint("player_id", "level_id", name="uq_progress_player_level"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    player_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False
    )
    level_id: Mapped[str] = mapped_column(String(48), nullable=False)
    stars: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    xp_earned: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hint_tier_max: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    best_code_lines: Mapped[int | None] = mapped_column(Integer, nullable=True)
    solution: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    player: Mapped[Player] = relationship(back_populates="progress")


class Project(Base):
    """A sandbox project; optionally published to the showcase."""

    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    board: Mapped[str] = mapped_column(String(16), nullable=False)
    board_mode: Mapped[str] = mapped_column(String(8), nullable=False, default="half")
    circuit: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    code: Mapped[str] = mapped_column(Text, nullable=False, default="")
    blockly_xml: Mapped[str | None] = mapped_column(Text, nullable=True)
    editor_mode: Mapped[str] = mapped_column(String(8), nullable=False, default="text")
    thumbnail: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_public: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    share_slug: Mapped[str | None] = mapped_column(String(16), unique=True, nullable=True)
    forked_from: Mapped[str | None] = mapped_column(String(16), nullable=True)
    views: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    forks: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    owner: Mapped[Player] = relationship(back_populates="projects")


class AgentAccess(Base):
    """One revocable MCP credential and explicitly shared snapshot per player."""

    __tablename__ = "agent_access"
    player_id: Mapped[str] = mapped_column(String(36), ForeignKey("players.id", ondelete="CASCADE"), primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    context: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    context_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CourseCertificate(Base):
    """Immutable self-study issuance record and exact downloadable PDF."""

    __tablename__ = "course_certificates"
    __table_args__ = (UniqueConstraint("player_id", "course_id", "course_version", name="uq_certificate_player_course_version"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    player_id: Mapped[str] = mapped_column(String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    course_id: Mapped[str] = mapped_column(String(80), nullable=False)
    course_version: Mapped[int] = mapped_column(Integer, nullable=False)
    course_title: Mapped[str] = mapped_column(String(240), nullable=False)
    course_path: Mapped[str] = mapped_column(String(160), nullable=False)
    learner_name: Mapped[str] = mapped_column(String(80), nullable=False)
    percent: Mapped[int] = mapped_column(Integer, nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    verification_url: Mapped[str] = mapped_column(String(300), nullable=False)
    pdf_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    pdf: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


class DiscussionThread(Base):
    """One community discussion, optionally attached to a published showcase project."""

    __tablename__ = "discussion_threads"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    author_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True
    )
    category: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    board: Mapped[str | None] = mapped_column(String(16), nullable=True)
    project_slug: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    views: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Denormalized for the list query; maintained by every reply create/delete.
    reply_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_solved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_activity_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    author: Mapped[Player] = relationship(back_populates="discussion_threads")
    posts: Mapped[list["DiscussionPost"]] = relationship(
        back_populates="thread", cascade="all, delete-orphan", order_by="DiscussionPost.created_at"
    )


class DiscussionPost(Base):
    """A reply in a discussion. The opening post lives on the thread itself."""

    __tablename__ = "discussion_posts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    thread_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("discussion_threads.id", ondelete="CASCADE"), nullable=False, index=True
    )
    author_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    is_answer: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    thread: Mapped[DiscussionThread] = relationship(back_populates="posts")
    author: Mapped[Player] = relationship(back_populates="discussion_posts")


class AuditEvent(Base):
    """An append-only record of a sensitive action (see ``services/audit.py``).

    It names the acting player and the target, never passwords, tokens or message bodies.
    """

    __tablename__ = "audit_events"
    __table_args__ = (Index("ix_audit_events_target", "target_type", "target_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow, index=True)
    actor_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("players.id", ondelete="SET NULL"), nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    target_type: Mapped[str] = mapped_column(String(32), nullable=False)
    target_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    detail: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    request_id: Mapped[str | None] = mapped_column(String(64), nullable=True)


class RateLimitBucket(Base):
    """A fixed-window request counter shared by every API worker through the database."""

    __tablename__ = "rate_limit_buckets"
    __table_args__ = (PrimaryKeyConstraint("key", "window_start", name="pk_rate_limit_buckets"),)

    key: Mapped[str] = mapped_column(String(160), nullable=False)
    window_start: Mapped[int] = mapped_column(Integer, nullable=False)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class CourseProgress(Base):
    """One player's progress in one catalogue course (``content/course-catalog.json``).

    ``attempts``/``best_percent``/``last_percent`` count exams graded on the server.
    ``imported_*`` keep browser history uploaded once from before progress was stored here; it was
    graded in the browser, so it is kept apart and reported as self-reported.
    """

    __tablename__ = "course_progress"
    __table_args__ = (PrimaryKeyConstraint("player_id", "course_id", name="pk_course_progress"),)

    player_id: Mapped[str] = mapped_column(String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    course_id: Mapped[str] = mapped_column(String(80), nullable=False)
    course_version: Mapped[int] = mapped_column(Integer, nullable=False)
    read_lessons: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    best_percent: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_percent: Mapped[int | None] = mapped_column(Integer, nullable=True)
    imported_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    imported_best_percent: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class CourseExamAttempt(Base):
    """One server-graded course exam attempt. Answers are not stored, only the score."""

    __tablename__ = "course_exam_attempts"
    __table_args__ = (Index("ix_course_exam_attempts_player_course", "player_id", "course_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    player_id: Mapped[str] = mapped_column(String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    course_id: Mapped[str] = mapped_column(String(80), nullable=False)
    course_version: Mapped[int] = mapped_column(Integer, nullable=False)
    percent: Mapped[int] = mapped_column(Integer, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class PathEnrollment(Base):
    """A player's enrollment in a learning path from ``content/paths.json``.

    Enrollment only decides which paths a learner follows (``GET /api/paths/mine``). Module status and
    completion are computed from course progress on every read, never stored here, so they follow
    course version changes the same way course passes do. ``path_version`` records the version the
    learner enrolled in, for information.
    """

    __tablename__ = "path_enrollments"
    __table_args__ = (PrimaryKeyConstraint("player_id", "path_id", name="pk_path_enrollments"),)

    player_id: Mapped[str] = mapped_column(String(36), ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    path_id: Mapped[str] = mapped_column(String(80), nullable=False)
    path_version: Mapped[int] = mapped_column(Integer, nullable=False)
    enrolled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
