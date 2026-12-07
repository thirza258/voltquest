"""SQLAlchemy engine, schema initialization and session lifecycle."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings

from .base import Base


def _make_engine():
    settings = get_settings()
    kwargs: dict = {"pool_pre_ping": True, "future": True}
    if settings.is_sqlite:
        kwargs["connect_args"] = {"check_same_thread": False}
        if settings.is_memory_sqlite:
            # One shared connection so every session sees the same in-memory db.
            kwargs["poolclass"] = StaticPool
            kwargs.pop("pool_pre_ping", None)
    created = create_engine(settings.database_url, **kwargs)
    if settings.is_sqlite:
        # SQLite ignores declared foreign keys (and their ON DELETE CASCADE) unless each
        # connection turns enforcement on.
        @event.listens_for(created, "connect")
        def _enable_foreign_keys(dbapi_connection, _record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    return created


engine = _make_engine()
SessionLocal = sessionmaker(
    bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, class_=Session
)


def create_all() -> None:
    """Bring the schema up to date with migrations (called at application startup).

    The name is kept from the ``create_all`` era; existing databases created that way are adopted
    by the idempotent baseline revision (see ``app/db/migrations``).
    """
    from . import models  # noqa: F401  (registers the mappers)
    from .migrate import upgrade

    upgrade(engine)


def drop_all() -> None:
    """Drop every application table and the migration record (tests only)."""
    from . import models  # noqa: F401
    from sqlalchemy import text

    Base.metadata.drop_all(bind=engine)
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS alembic_version"))


@contextmanager
def session_scope() -> Iterator[Session]:
    """Close every session and roll back failures; services commit successes."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
