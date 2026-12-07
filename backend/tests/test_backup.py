"""Logical backup and tested restore (PRD §3.5): every row survives a round trip."""

from __future__ import annotations

import gzip
import json
from datetime import datetime, timezone

import pytest
from sqlalchemy import select, text

from app.db import backup, migrate
from app.db.models import (
    AuditEvent,
    CourseCertificate,
    CourseProgress,
    DiscussionPost,
    DiscussionThread,
    PathEnrollment,
    Player,
    Project,
)
from app.db.session import create_all, drop_all, engine, session_scope


def _snapshot():
    with engine.connect() as connection:
        return {table.name: [dict(row) for row in connection.execute(select(table).order_by(*table.primary_key.columns)).mappings()]
                for table in backup._reflect(connection)}


def _revision():
    with engine.connect() as connection:
        return migrate.current_revision(connection)


def _seed():
    with session_scope() as db:
        player = Player(display_name="Backup Ada", xp=420, settings={"theme": "dark"}, username="backup_ada", password_hash="x")
        db.add(player)
        db.flush()
        project = Project(owner_id=player.id, name="Blinker", board="uno", board_mode="half", circuit={"parts": [1, 2]},
                          code="void setup(){}", is_public=True, share_slug="blink-1234")
        thread = DiscussionThread(author_id=player.id, category="help", title="Backups?", body="How do I back up?")
        db.add_all([project, thread])
        db.flush()
        db.add(DiscussionPost(thread_id=thread.id, author_id=player.id, body="Use app.db.backup"))
        db.add(CourseCertificate(id="2b0f7f0e-4b39-4c4f-9f0e-000000000001", player_id=player.id, course_id="c1",
                                 course_version=1, course_title="Course", course_path="/courses/c1", learner_name="Ada",
                                 percent=100, issued_at=datetime(2026, 12, 1, 8, 30, tzinfo=timezone.utc),
                                 verification_url="https://example.test/certificates/1", pdf=b"%PDF-\x00\xff binary",
                                 pdf_sha256="0" * 64))
        db.add(AuditEvent(actor_id=player.id, action="player.renamed", target_type="player", target_id=player.id, detail={"a": 1}))
        db.add(PathEnrollment(player_id=player.id, path_id="network-engineer", path_version=1,
                              enrolled_at=datetime(2026, 12, 7, 9, 0, tzinfo=timezone.utc)))
        db.commit()


def test_round_trip_restores_every_row_exactly(database_schema, tmp_path):
    _seed()
    before = _snapshot()
    target = tmp_path / "nested" / "voltquest.json.gz"
    counts = backup.export(engine, target)
    assert counts["players"] == 1 and counts["course_certificates"] == 1 and counts["audit_events"] == 1
    assert counts["path_enrollments"] == 1
    assert not (tmp_path / "nested" / "voltquest.json.gz.partial").exists()

    drop_all()
    create_all()
    assert backup.restore(engine, target) == counts
    assert _snapshot() == before
    with session_scope() as db:
        certificate = db.scalar(select(CourseCertificate))
        assert certificate.pdf == b"%PDF-\x00\xff binary"
        assert db.scalar(select(Project)).circuit == {"parts": [1, 2]}


def test_restore_refuses_a_database_with_rows(database_schema, tmp_path):
    _seed()
    target = tmp_path / "backup.json.gz"
    backup.export(engine, target)
    with pytest.raises(backup.BackupError, match="empty database"):
        backup.restore(engine, target)


def test_a_backup_from_an_older_schema_restores_into_the_current_one(database_schema, tmp_path):
    drop_all()
    migrate.upgrade(engine, "0002_security_foundation")
    with engine.begin() as connection:
        connection.execute(text("INSERT INTO players (id, display_name, xp, settings, created_at, token_version) "
                                "VALUES ('p-old', 'Older Ada', 50, '{}', '2026-11-01 10:00:00', 3)"))
    target = tmp_path / "old.json.gz"
    backup.export(engine, target)
    document = backup.read(target)
    assert document["schema_revision"] == "0002_security_foundation" and "course_progress" not in document["tables"]

    for prepare in (drop_all, create_all):  # an unmigrated database, then an empty one already at head
        drop_all()
        prepare()
        assert backup.restore(engine, target)["players"] == 1
        assert _revision() == migrate.head_revision()
        with session_scope() as db:
            player = db.get(Player, "p-old")
            assert player.display_name == "Older Ada" and player.token_version == 3
            assert db.scalars(select(CourseProgress)).all() == []


def test_restore_refuses_unknown_revisions_and_other_files(database_schema, tmp_path):
    target = tmp_path / "backup.json.gz"
    backup.export(engine, target)
    document = backup.read(target)
    document["schema_revision"] = "9999_from_the_future"
    with gzip.open(target, "wt", encoding="utf-8") as handle:
        json.dump(document, handle)
    with pytest.raises(backup.BackupError, match="does not know"):
        backup.restore(engine, target)

    junk = tmp_path / "junk.json.gz"
    junk.write_bytes(b"not gzip")
    with pytest.raises(backup.BackupError, match="not a readable"):
        backup.restore(engine, junk)
    other = tmp_path / "other.json.gz"
    with gzip.open(other, "wt", encoding="utf-8") as handle:
        json.dump({"format": "something-else"}, handle)
    with pytest.raises(backup.BackupError, match="format version"):
        backup.restore(engine, other)


def test_a_failed_restore_leaves_the_database_empty(database_schema, tmp_path):
    _seed()
    target = tmp_path / "backup.json.gz"
    backup.export(engine, target)
    document = backup.read(target)
    document["tables"]["discussion_posts"][0]["thread_id"] = "missing-thread"  # violates a foreign key
    with gzip.open(target, "wt", encoding="utf-8") as handle:
        json.dump(document, handle)
    drop_all()
    create_all()
    with pytest.raises(Exception):
        backup.restore(engine, target)
    with engine.connect() as connection:
        assert connection.execute(text("SELECT COUNT(*) FROM players")).scalar() == 0


def test_cli_reports_counts_and_errors(database_schema, tmp_path, capsys):
    _seed()
    target = tmp_path / "cli.json.gz"
    assert backup.main(["export", str(target)]) == 0
    assert "players: 1" in capsys.readouterr().out
    assert backup.main(["restore", str(target)]) == 1
    assert "already has rows" in capsys.readouterr().err
    assert backup.main(["bogus"]) == 2
