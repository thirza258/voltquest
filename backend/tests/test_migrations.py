"""Migrations: empty and pre-migration databases reach the same schema as the models, safely."""

from __future__ import annotations

import threading

import pytest
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, inspect, select, text

from app.db.base import Base
from app.db import models
from app.db.migrate import current_revision, head_revision, upgrade

BASELINE_TABLES = ["players", "agent_access", "course_certificates", "discussion_threads", "progress", "projects", "discussion_posts"]


def file_engine(tmp_path, name="voltquest.db"):
    return create_engine(f"sqlite:///{tmp_path / name}", future=True)


def schema_differences(engine):
    with engine.connect() as conn:
        return compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}), Base.metadata)


def test_empty_database_upgrades_to_exactly_the_model_schema(tmp_path):
    engine = file_engine(tmp_path)
    upgrade(engine)
    with engine.connect() as conn:
        assert current_revision(conn) == head_revision()
    assert schema_differences(engine) == []


def test_create_all_database_is_adopted_with_its_rows(tmp_path):
    engine = file_engine(tmp_path)
    # A database from before migrations: the baseline schema (what create_all made) and no version record.
    upgrade(engine, "0001_baseline")
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE alembic_version"))
    assert sorted(inspect(engine).get_table_names()) == sorted(BASELINE_TABLES)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO players (id, display_name, xp, settings, created_at) "
                          "VALUES ('p-1', 'Ada', 120, '{}', '2026-01-01 00:00:00')"))
    assert "alembic_version" not in inspect(engine).get_table_names()
    upgrade(engine)
    with engine.connect() as conn:
        assert current_revision(conn) == head_revision()
        assert conn.execute(text("SELECT xp, token_version FROM players")).one() == (120, 0)
    assert schema_differences(engine) == []


def test_upgrading_again_is_a_no_op(tmp_path):
    engine = file_engine(tmp_path)
    upgrade(engine)
    upgrade(engine)
    assert schema_differences(engine) == []


def test_workers_starting_together_wait_for_one_upgrade(tmp_path):
    errors = []

    def start():
        try:
            upgrade(file_engine(tmp_path))
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(exc)

    threads = [threading.Thread(target=start) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    assert schema_differences(file_engine(tmp_path)) == []


def test_sqlite_enforces_foreign_keys_and_cascades(db_session):
    player = models.Player(display_name="Cascade")
    db_session.add(player)
    db_session.commit()
    db_session.add(models.Progress(player_id=player.id, level_id="w1-l1", stars=1))
    db_session.commit()
    db_session.delete(player)
    db_session.commit()
    assert db_session.execute(select(models.Progress)).first() is None
    db_session.add(models.Progress(player_id="missing-player", level_id="w1-l1"))
    with pytest.raises(Exception, match="FOREIGN KEY"):
        db_session.commit()
    db_session.rollback()
    assert db_session.execute(text("PRAGMA foreign_keys")).scalar_one() == 1
