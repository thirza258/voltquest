"""Schema migrations (Alembic), applied at startup and from the command line.

    python -m app.db.migrate upgrade     # apply every pending revision (what startup does)
    python -m app.db.migrate current     # print the database revision
    python -m app.db.migrate heads       # print the newest revision in the code

New revisions: ``.venv/bin/alembic revision --autogenerate -m "..."`` from ``backend/``, then review
the generated file. Several API workers may start together, so upgrades run under a lock: a
PostgreSQL advisory lock, or an exclusive file lock beside a SQLite database file.
"""

from __future__ import annotations

import contextlib
import fcntl
import sys
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"
#: Arbitrary constant naming VoltQuest's PostgreSQL advisory lock.
ADVISORY_LOCK_ID = 7_316_204_511


def alembic_config(connection: Connection | None = None) -> Config:
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    if connection is not None:
        config.attributes["connection"] = connection
    return config


def head_revision() -> str:
    return ScriptDirectory.from_config(alembic_config()).get_current_head()


def current_revision(connection: Connection) -> str | None:
    return MigrationContext.configure(connection).get_current_revision()


@contextlib.contextmanager
def _file_lock(engine: Engine):
    database = engine.url.database
    if not database or database == ":memory:":
        yield
        return
    lock_path = Path(database).with_name(Path(database).name + ".migrate.lock")
    with open(lock_path, "w") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def _locked(engine: Engine, action) -> None:
    """Run ``action(connection)`` while holding the migration lock, then commit."""
    if engine.dialect.name == "postgresql":
        with engine.connect() as conn:
            conn.execute(text("SELECT pg_advisory_lock(:id)"), {"id": ADVISORY_LOCK_ID})
            try:
                action(conn)
                conn.commit()
            finally:
                conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": ADVISORY_LOCK_ID})
                conn.commit()
        return
    with _file_lock(engine), engine.connect() as conn:
        action(conn)
        conn.commit()


def upgrade(engine: Engine, revision: str = "head") -> None:
    """Apply pending revisions; concurrent callers wait for the first one to finish."""
    _locked(engine, lambda conn: command.upgrade(alembic_config(conn), revision))


def downgrade(engine: Engine, revision: str) -> None:
    """Revert to ``revision``. Downgrades drop tables and columns: only the backup restore uses this,
    and only on an empty database."""
    _locked(engine, lambda conn: command.downgrade(alembic_config(conn), revision))


def known_revision(revision: str) -> bool:
    try:
        return ScriptDirectory.from_config(alembic_config()).get_revision(revision) is not None
    except Exception:  # alembic raises several types for unknown or malformed ids
        return False


def main(argv: list[str]) -> int:
    from app.db.session import engine

    action = argv[1] if len(argv) > 1 else "upgrade"
    if action == "upgrade":
        upgrade(engine)
        action = "current"
    if action == "current":
        with engine.connect() as conn:
            print(current_revision(conn) or "(empty database)")
        return 0
    if action == "heads":
        print(head_revision())
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
