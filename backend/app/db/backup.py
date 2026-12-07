"""Portable logical backup and restore (PRD §3.5, §8.4).

``export`` writes every table, parents before children, to one gzip-compressed JSON file together
with the schema revision. It reads in one transaction (REPEATABLE READ on PostgreSQL), so rows stay
consistent with each other while the API keeps writing.

``restore`` loads such a file into an *empty* database: it brings the schema to the backup's revision
(migrating an unmigrated database up, or an empty migrated one down), loads every row in one
transaction, then upgrades to the current revision. A backup taken before later migrations therefore
restores into the current version. A database with rows is refused.

Tables are read from the database itself (reflection), not from the current models, so a backup and
a restore both work at any schema revision. It works the same on SQLite and PostgreSQL, so a backup
can also move a deployment between them. Rate-limit counters are not backed up.

For large PostgreSQL deployments, ``pg_dump``/``pg_restore`` remain the faster option; this module is
the path the test suite exercises (``tests/test_backup.py``)::

    python -m app.db.backup export backups/voltquest-2026-12-07.json.gz
    python -m app.db.backup restore backups/voltquest-2026-12-07.json.gz
"""

from __future__ import annotations

import base64
import gzip
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import DateTime, Engine, LargeBinary, MetaData, func, insert, inspect, select

from app.db import migrate

FORMAT = "voltquest-backup"
FORMAT_VERSION = 1
SKIPPED_TABLES = frozenset({"rate_limit_buckets", "alembic_version"})


class BackupError(RuntimeError):
    """The backup file or the target database is not suitable for a restore."""


def _reflect(connection) -> list:
    """The database's own tables, parents before children, without bookkeeping tables."""
    metadata = MetaData()
    metadata.reflect(bind=connection)
    return [table for table in metadata.sorted_tables if table.name not in SKIPPED_TABLES]


def _encode(column, value):
    if value is None:
        return None
    if isinstance(column.type, LargeBinary):
        return base64.b64encode(value).decode("ascii")
    if isinstance(column.type, DateTime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    return value


def _decode(column, value):
    if value is None:
        return None
    if isinstance(column.type, LargeBinary):
        return base64.b64decode(value)
    if isinstance(column.type, DateTime):
        return datetime.fromisoformat(value)
    return value


def export(engine: Engine, path: str | Path) -> dict:
    """Write a backup of ``engine``'s database to ``path``; returns the row count per table."""
    options = {"isolation_level": "REPEATABLE READ"} if engine.dialect.name == "postgresql" else {}
    counts, tables = {}, {}
    with engine.connect().execution_options(**options) as connection, connection.begin():
        revision = migrate.current_revision(connection)
        if revision is None:
            raise BackupError("The database has no schema revision; run migrations first")
        for table in _reflect(connection):
            order = list(table.primary_key.columns) or list(table.columns)
            rows = connection.execute(select(table).order_by(*order)).mappings()
            tables[table.name] = [{column.name: _encode(column, row[column.name]) for column in table.columns} for row in rows]
            counts[table.name] = len(tables[table.name])
    document = {
        "format": FORMAT,
        "format_version": FORMAT_VERSION,
        "schema_revision": revision,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "tables": tables,
    }
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".partial")
    with gzip.open(partial, "wt", encoding="utf-8") as handle:
        json.dump(document, handle, ensure_ascii=False)
    partial.replace(target)  # a crash mid-write never leaves a truncated file under the real name
    return counts


def read(path: str | Path) -> dict:
    try:
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            document = json.load(handle)
    except (OSError, ValueError) as exc:
        raise BackupError(f"{path} is not a readable VoltQuest backup: {exc}") from exc
    if not isinstance(document, dict) or document.get("format") != FORMAT or document.get("format_version") != FORMAT_VERSION:
        raise BackupError(f"{path} is not a VoltQuest backup in format version {FORMAT_VERSION}")
    if not isinstance(document.get("tables"), dict) or not isinstance(document.get("schema_revision"), str):
        raise BackupError(f"{path} is incomplete")
    return document


def _row_counts(engine: Engine) -> dict:
    with engine.connect() as connection:
        return {table.name: connection.scalar(select(func.count()).select_from(table)) for table in _reflect(connection)}


def _match_revision(engine: Engine, revision: str) -> None:
    """Bring an empty database to ``revision``; refuse one that holds rows."""
    if not migrate.known_revision(revision):
        raise BackupError(f"The backup is at schema revision {revision}, which this version of VoltQuest does not know. "
                          "Restore it with the version that made it, or a newer one.")
    with engine.connect() as connection:
        current = migrate.current_revision(connection)
        legacy_tables = not current and bool(set(inspect(connection).get_table_names()) - SKIPPED_TABLES)
    full = sorted(name for name, count in _row_counts(engine).items() if count)
    if full:
        raise BackupError(f"Table {full[0]} already has rows; restore only into an empty database")
    if legacy_tables:
        raise BackupError("The database has tables but no schema revision; restore into a new, empty database")
    if current is None:
        migrate.upgrade(engine, revision)
    elif current != revision:
        if _is_ancestor(revision, current):
            migrate.downgrade(engine, revision)
        else:
            migrate.upgrade(engine, revision)


def _is_ancestor(revision: str, of: str) -> bool:
    from alembic.script import ScriptDirectory

    script = ScriptDirectory.from_config(migrate.alembic_config())
    return any(item.revision == revision for item in script.iterate_revisions(of, "base"))


def restore(engine: Engine, path: str | Path, *, upgrade_after: bool = True) -> dict:
    """Load a backup into an empty database (see the module docstring); returns the row count per table."""
    document = read(path)
    _match_revision(engine, document["schema_revision"])
    counts = {}
    with engine.begin() as connection:
        tables = _reflect(connection)
        unknown = set(document["tables"]) - {table.name for table in tables}
        if unknown:
            raise BackupError(f"The backup has tables its schema revision does not define: {sorted(unknown)}")
        for table in tables:
            rows = document["tables"].get(table.name, [])
            columns = {column.name: column for column in table.columns}
            decoded = [{name: _decode(columns[name], value) for name, value in row.items() if name in columns} for row in rows]
            if decoded:
                connection.execute(insert(table), decoded)
            counts[table.name] = len(decoded)
    if upgrade_after:
        migrate.upgrade(engine)
    return counts


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] not in {"export", "restore"}:
        print("usage: python -m app.db.backup export|restore <file.json.gz>", file=sys.stderr)
        return 2
    from app.db.session import engine

    try:
        counts = export(engine, argv[1]) if argv[0] == "export" else restore(engine, argv[1])
    except BackupError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    for name, count in counts.items():
        print(f"{name}: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
