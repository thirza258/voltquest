"""Application data: SQLite databases with their logs, property lists, Android preferences and mobile backups.

Databases are made by the real SQLite library, so deleted rows, free pages and log frames look the way SQLite leaves
them. Only what SQLite draws at random (log salts, journal nonce) and its version number are replaced by fixed values,
with every checksum calculated again. All applications, people and packages are fictional.
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import hashlib
import io
import plistlib
import sqlite3
import struct
import tarfile
import tempfile
import zlib
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape, quoteattr

from .clock import UTC, cocoa, cocoa_ns, micros, unix, unix_ms, webkit

Statement = str | tuple[str, Sequence]
CHECKPOINT = "CHECKPOINT"
"""As a later statement: copy the write-ahead log into the database. The next change starts the log again from its beginning."""
LIBRARY = 3_046_000
"""Version number written into every header instead of the version of the machine that ran the generator."""


# -- SQLite -----------------------------------------------------------------------------------------------------------
@dataclasses.dataclass(frozen=True)
class Removed:
    """A row that existed after the script or after one of the later changes, and does not exist at the end.

    ``key`` is the rowid, or the primary key values of a WITHOUT ROWID table. ``ids`` are the record ids under which the
    workbench shows the row: ``recovered/...`` where its content is still complete (a frame of the log has its own form,
    ``recovered/wal<frame>-...``), or ``table/key`` when the main file still has the row and only the log deletes it.
    A row whose content was partly overwritten has no id here, although the workbench may still find a part of it.
    """

    table: str
    key: int | tuple
    values: dict[str, Any]
    ids: list[str]


@dataclasses.dataclass(frozen=True)
class Database:
    main: bytes
    wal: bytes | None = None
    journal: bytes | None = None
    removed: tuple[Removed, ...] = ()

    def files(self, name: str) -> dict[str, bytes]:
        """The database and its log under the names SQLite uses: ``chat.db``, ``chat.db-wal``, ``chat.db-journal``."""
        found = {name: self.main, f"{name}-wal": self.wal, f"{name}-journal": self.journal}
        return {key: data for key, data in found.items() if data is not None}

    def gone(self, table: str, key: int | tuple) -> Removed:
        """The deleted row with this rowid or primary key, for example to take its record id for an answer."""
        return next(row for row in self.removed if row.table == table and row.key == key)


def _fixed(seed: str, label: str) -> int:
    return int.from_bytes(hashlib.sha256(f"{seed}/{label}".encode()).digest()[:4], "big")


def _split(text: str) -> list[str]:
    """Separate statements, also when a string literal or a trigger contains semicolons."""
    out, start = [], 0
    for at, char in enumerate(text):
        if char == ";" and sqlite3.complete_statement(text[start:at + 1]):
            out.append(text[start:at + 1])
            start = at + 1
    return out + ([text[start:]] if text[start:].strip() else [])


def _run(connection: sqlite3.Connection, statements: str | Iterable[Statement]) -> None:
    for item in [statements] if isinstance(statements, str) else statements:
        if isinstance(item, str):
            for sql in _split(item):
                connection.execute(sql)
        else:
            sql, values = item
            many = bool(values) and isinstance(values[0], (list, tuple))
            (connection.executemany if many else connection.execute)(sql, values)


def _transaction(connection: sqlite3.Connection, statements: str | Iterable[Statement]) -> None:
    connection.execute("BEGIN")
    _run(connection, statements)
    connection.execute("COMMIT")


@dataclasses.dataclass
class _Table:
    """Rows by rowid or primary key. ``order`` lists the column positions as a record stores them; ``alias`` is the
    INTEGER PRIMARY KEY column, which a record stores as NULL because the rowid holds its value."""

    columns: list[str]
    order: list[int]
    alias: int | None
    keyless: bool
    rows: dict[int | tuple, tuple]

    def stored(self, values: Sequence[Any]) -> list[Any]:
        return [None if index == self.alias else values[index] for index in self.order]


def _rows(connection: sqlite3.Connection) -> dict[str, _Table]:
    out = {}
    for name, sql in connection.execute("SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").fetchall():
        if sql.upper().startswith("CREATE VIRTUAL"):
            continue
        quoted = '"' + name.replace('"', '""') + '"'
        info = connection.execute(f"PRAGMA table_info({quoted})").fetchall()
        keys = [column[0] for column in sorted(info, key=lambda column: column[5]) if column[5]]
        keyless = "WITHOUT ROWID" in " ".join(sql.upper().split())
        alias = keys[0] if not keyless and len(keys) == 1 and info[keys[0]][2].upper() == "INTEGER" else None
        order = [*keys, *(column[0] for column in info if column[0] not in keys)] if keyless else [column[0] for column in info]
        found = connection.execute(f"SELECT {'NULL' if keyless else '_rowid_'}, * FROM {quoted}").fetchall()
        out[name] = _Table([column[1] for column in info], order, alias, keyless, {tuple(row[1:][index] for index in keys) if keyless else row[0]: row[1:] for row in found})
    return out


def _rows_of(database: bytes) -> dict[str, _Table]:
    """Rows of a database file on its own, without its log."""
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "copy.db"
        path.write_bytes(database)
        connection = sqlite3.connect(path)
        try:
            return _rows(connection)
        finally:
            connection.close()


def _varint(value: int) -> bytes:
    if value < 0 or value >= 1 << 56:
        raise ValueError("only varints of up to eight bytes are written here")
    out = [value & 127]
    while value := value >> 7:
        out.append(value & 127 | 128)
    return bytes(reversed(out))


def record(values: Sequence[Any], encoding: str = "utf-8") -> bytes:
    """One row in SQLite's record format. An INTEGER PRIMARY KEY is stored as None because the rowid holds its value."""
    types, body = [], b""
    for value in values:
        if value is None:
            types.append(0)
        elif isinstance(value, int):
            if value in (0, 1):
                types.append(8 + value)
                continue
            kind, size = next((kind, size) for kind, size in ((1, 1), (2, 2), (3, 3), (4, 4), (5, 6), (6, 8)) if -(1 << size * 8 - 1) <= value < 1 << size * 8 - 1)
            types.append(kind)
            body += value.to_bytes(size, "big", signed=True)
        elif isinstance(value, float):
            types.append(7)
            body += struct.pack(">d", value)
        else:
            data = value.encode(encoding) if isinstance(value, str) else bytes(value)
            types.append(12 + 2 * len(data) + isinstance(value, str))
            body += data
    header = b"".join(_varint(kind) for kind in types)
    size = len(header) + 1
    return _varint(size if size < 128 else size + 1) + header + body


def _id_part(value: Any) -> str:
    """Text of a name or key inside a record id; the characters that separate the parts of a reference are encoded."""
    text = "NULL" if value is None else f"x'{value.hex()}'" if isinstance(value, bytes) else str(value)
    return "".join(f"%{ord(char):02X}" if char in "%#/:@" or ord(char) < 32 or 127 <= ord(char) < 160 else char for char in text)


def row_id(table: str, key: int | tuple) -> str:
    """Record id of a live row: ``messages/12``, or ``settings/theme,dark`` for a WITHOUT ROWID table."""
    return f"{_id_part(table)}/{key if isinstance(key, int) else ','.join(_id_part(part).replace(',', '%2C') for part in key)}"


def remains(database: bytes, rowid: int | None, values: Sequence[Any], log: bytes = b"") -> list[str]:
    """Record ids of the places in a database and its write-ahead log where a deleted row can still be read completely.

    Deleting overwrites at most the first four bytes of a cell, so the bytes behind them are searched in every page.
    ``values`` are in the order of the stored record; ``rowid`` is None for a WITHOUT ROWID table.
    """
    page_size = struct.unpack_from(">H", database, 16)[0]
    page_size = 65536 if page_size == 1 else page_size
    encoding = {2: "utf-16-le", 3: "utf-16-be"}.get(struct.unpack_from(">I", database, 56)[0], "utf-8")
    content, usable = record(values, encoding), page_size - database[20]
    cell = _varint(len(content)) + (b"" if rowid is None else _varint(rowid)) + content
    found = []
    # A longer record continues on overflow pages, where its parts are not next to each other.
    if len(content) > (usable - 35 if rowid is not None else (usable - 12) * 64 // 255 - 23) or len(cell) < 8:
        return found
    pages = [(f"{start // page_size + 1}", database[start:start + page_size]) for start in range(0, len(database), page_size)]
    pages += [(f"wal{index + 1}", log[start + 24:start + 24 + page_size]) for index, start in enumerate(range(32, len(log), page_size + 24))]
    for label, page in pages:
        at = 3
        while (at := page.find(cell[4:], at + 1)) >= 0:
            found.append(f"recovered/{label}-{at - 4}")
    return found


def _set_library(page: bytearray, offset: int = 0) -> None:
    struct.pack_into(">I", page, offset + 96, LIBRARY)


def _wal_sums(data: bytes | bytearray, big: bool, seed: tuple[int, int] = (0, 0)) -> tuple[int, int]:
    first, second = seed
    words = struct.unpack(f"{'>' if big else '<'}{len(data) // 4}I", data)
    for at in range(0, len(words), 2):
        first = (first + words[at] + second) & 0xFFFFFFFF
        second = (second + words[at + 1] + first) & 0xFFFFFFFF
    return first, second


def _fixed_wal(raw: bytes, page_size: int, seed: str, generation: int) -> bytes:
    """The frames of the current log generation with fixed salts, the fixed version number and new checksums."""
    if not raw:
        return b""
    big, step = struct.unpack_from(">I", raw)[0] & 1 == 1, 24 + page_size
    salts, fixed = raw[16:24], struct.pack(">II", (_fixed(seed, "salt") + generation) & 0xFFFFFFFF, _fixed(seed, f"salt {generation}"))
    out = bytearray(raw[:16] + fixed)
    sums = _wal_sums(out, big)
    out += struct.pack(">II", *sums)
    for at in range(32, len(raw) - step + 1, step):
        if raw[at + 8:at + 16] != salts:
            break
        head, page = raw[at:at + 8], bytearray(raw[at + 24:at + step])
        if struct.unpack_from(">I", head)[0] == 1:
            _set_library(page)
        sums = _wal_sums(page, big, _wal_sums(head, big, sums))
        out += head + fixed + struct.pack(">II", *sums) + page
    return bytes(out)


def _fixed_journal(raw: bytes, page_size: int, seed: str, hot_pages: int | None) -> bytes:
    """Page images with a fixed nonce. ``hot_pages`` restores the header, as if the program had been stopped before the
    journal was closed; without it the header stays empty, which is how a finished transaction leaves it."""
    sector, step, out, seeds, count = 512, page_size + 8, bytearray(raw), [], 0
    for at in range(sector, len(raw) - step + 1, step):
        page = bytearray(raw[at + 4:at + 4 + page_size])
        number, total = struct.unpack_from(">I", raw, at)[0], sum(page[i] for i in range(page_size - 200, 0, -200))
        if not number:
            break
        nonce = (struct.unpack_from(">I", raw, at + 4 + page_size)[0] - total) & 0xFFFFFFFF
        # Images of an older, longer transaction can follow; they were written with another nonce.
        if nonce not in seeds:
            seeds.append(nonce)
        count += seeds.index(nonce) == 0
        if number == 1:
            _set_library(page)
            total = sum(page[i] for i in range(page_size - 200, 0, -200))
        out[at + 4:at + 4 + page_size] = page
        struct.pack_into(">I", out, at + 4 + page_size, (_fixed(seed, f"nonce {seeds.index(nonce)}") + total) & 0xFFFFFFFF)
    out[:28] = bytes(28) if hot_pages is None else struct.pack(">8s5I", bytes.fromhex("d9d505f920a163d7"), count, _fixed(seed, "nonce 0"), hot_pages, sector, page_size)
    return bytes(out)


def sqlite_file(script: str | Iterable[Statement], *, page_size: int = 4096, journal_mode: str = "delete", checkpoint: bool = True, secure_delete: bool = False, deletes: Iterable[Statement | list[Statement]] = (),
                encoding: str = "UTF-8", auto_vacuum: str = "none", user_version: int = 0, application_id: int = 0, seed: str = "voltquest") -> Database:
    """Builds a database from SQL and returns its bytes, with the log when there is one.

    ``script`` creates tables and rows in one transaction: SQL text, or a list of statements where ``(sql, values)`` binds
    one row and ``(sql, [values, ...])`` many. ``deletes`` are the later changes (deletes, updates, inserts). Each item is
    its own transaction; a list of statements is one transaction together; ``CHECKPOINT`` works in WAL mode.

    ``secure_delete=False`` keeps the content of deleted rows in free blocks, unallocated space and free pages, as most
    applications do. ``journal_mode``:

    - ``delete``: only the database, all changes applied.
    - ``wal``: the later changes stay in ``wal`` and the main file is older. With ``checkpoint=False`` the rows of
      ``script`` are only in the log too, and the main file holds nothing but its first page.
    - ``persist``: all changes applied; ``journal`` holds the pages as they were before the last transaction.
    - ``hot``: like ``persist``, but the journal is still active, so SQLite undoes the last transaction when it opens it.
    """
    if journal_mode not in {"delete", "wal", "persist", "hot"}:
        raise ValueError(f"unknown journal mode {journal_mode}")
    later = list(deletes)
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "database.db"
        connection = sqlite3.connect(path, isolation_level=None)
        try:
            for pragma in (f"page_size = {page_size}", f"encoding = '{encoding}'", f"auto_vacuum = {auto_vacuum}", f"secure_delete = {'ON' if secure_delete else 'OFF'}", f"user_version = {user_version}", f"application_id = {application_id}"):
                connection.execute(f"PRAGMA {pragma}")
            wal = journal_mode == "wal"
            if wal:
                connection.execute("PRAGMA journal_mode = WAL")
                connection.execute("PRAGMA wal_autocheckpoint = 0")
            _transaction(connection, script)
            if wal and checkpoint:
                connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            elif not wal and journal_mode != "delete":
                connection.execute("PRAGMA journal_mode = PERSIST")
            seen, log, generation, pages = [_rows(connection)], bytearray(), 0, 0
            log_path, journal_path = Path(f"{path}-wal"), Path(f"{path}-journal")

            def keep_log() -> None:
                # A restarted log overwrites the old one from its beginning; what it does not reach stays in the file.
                part = _fixed_wal(log_path.read_bytes() if log_path.exists() else b"", page_size, seed, generation)
                log[:len(part)] = part

            for item in later:
                if item == CHECKPOINT:
                    keep_log()
                    connection.execute("PRAGMA wal_checkpoint(PASSIVE)")
                    generation += 1
                    continue
                pages = connection.execute("PRAGMA page_count").fetchone()[0]
                _transaction(connection, item if isinstance(item, list) else [item])
                seen.append(_rows(connection))
            keep_log()
            # The connection is still open: closing it would apply the log to the database and delete it.
            main = bytearray(path.read_bytes())
            journal = journal_path.read_bytes() if journal_mode in {"persist", "hot"} and journal_path.exists() else None
        finally:
            connection.close()
    _set_library(main)
    main = bytes(main)
    if journal is not None:
        journal = _fixed_journal(journal, page_size, seed, pages if journal_mode == "hot" else None)
    after, kept = seen[-1], _rows_of(main) if wal else {}
    gone: dict[tuple[str, int | tuple], tuple[_Table, tuple]] = {}
    for state in seen:
        for name, table in state.items():
            gone.update({(name, key): (table, values) for key, values in table.rows.items() if name not in after or key not in after[name].rows})
    removed = []
    for (name, key), (table, values) in gone.items():
        live = name in kept and key in kept[name].rows
        ids = [row_id(name, key)] if live else remains(main, None if table.keyless else key, table.stored(values), bytes(log))
        removed.append(Removed(name, key, dict(zip(table.columns, values)), ids))
    return Database(main, bytes(log) if wal else None, journal, tuple(removed))


def _insert(table: str, rows: Sequence[Mapping[str, Any]]) -> list[Statement]:
    """Insert statements for rows with the same keys."""
    if not rows:
        return []
    names = list(rows[0])
    return [(f"INSERT INTO {table} ({', '.join(names)}) VALUES ({', '.join('?' * len(names))})", [tuple(row[name] for name in names) for row in rows])]


# -- browsers ----------------------------------------------------------------------------------------------------------
TRANSITIONS = {"link": 0, "typed": 1, "bookmark": 2, "subframe": 3, "manual_subframe": 4, "generated": 5, "start_page": 6, "form": 7, "reload": 8, "keyword": 9, "keyword_generated": 10}
_CHAIN = 0x30000000  # First and last step of a redirect chain at once: an ordinary visit without redirects.
_ADDRESS_BAR = 0x02000000
DOWNLOAD_STATES = {"in_progress": 0, "complete": 1, "cancelled": 2, "interrupted": 4}


def _pages(visits: Sequence[Mapping[str, Any]]) -> tuple[list[str], dict[str, dict[str, Any]]]:
    """Distinct addresses in order of their first visit, with title, counts and last visit."""
    pages: dict[str, dict[str, Any]] = {}
    for visit in visits:
        page = pages.setdefault(visit["url"], {"id": len(pages) + 1, "title": "", "visits": 0, "typed": 0, "last": visit["at"]})
        page["title"] = visit.get("title") or page["title"]
        page["visits"] += 1
        page["typed"] += visit.get("transition") == "typed"
        page["last"] = max(page["last"], visit["at"])
    return list(pages), pages


def chromium_history(visits: Sequence[Mapping[str, Any]], *, downloads: Sequence[Mapping[str, Any]] = (), searches: Sequence[Mapping[str, Any]] = (), extra: Iterable[Statement] = (), **options) -> Database:
    """The ``History`` database of a Chromium browser.

    ``visits``: ``url, at`` and optionally ``title, transition`` (a key of ``TRANSITIONS`` or a number), ``from_visit`` (id
    of the earlier visit; ids count from 1 in list order) and ``seconds`` (time on the page).
    ``downloads``: ``path, chain`` (addresses in order) ``, at, size`` and optionally ``end, received, state, mime, referrer,
    tab_url, opened, accessed, danger``. ``searches``: ``term, url`` of a visited result page.
    """
    order, pages = _pages(visits)
    script: list[Statement] = [
        """CREATE TABLE meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR);
        CREATE TABLE urls(id INTEGER PRIMARY KEY AUTOINCREMENT,url LONGVARCHAR,title LONGVARCHAR,visit_count INTEGER DEFAULT 0 NOT NULL,typed_count INTEGER DEFAULT 0 NOT NULL,last_visit_time INTEGER NOT NULL,hidden INTEGER DEFAULT 0 NOT NULL);
        CREATE TABLE visits(id INTEGER PRIMARY KEY AUTOINCREMENT,url INTEGER NOT NULL,visit_time INTEGER NOT NULL,from_visit INTEGER,external_referrer_url TEXT,transition INTEGER DEFAULT 0 NOT NULL,segment_id INTEGER,visit_duration INTEGER DEFAULT 0 NOT NULL);
        CREATE TABLE keyword_search_terms (keyword_id INTEGER NOT NULL,url_id INTEGER NOT NULL,term LONGVARCHAR NOT NULL,normalized_term LONGVARCHAR NOT NULL);
        CREATE TABLE downloads (id INTEGER PRIMARY KEY,guid VARCHAR NOT NULL,current_path LONGVARCHAR NOT NULL,target_path LONGVARCHAR NOT NULL,start_time INTEGER NOT NULL,received_bytes INTEGER NOT NULL,total_bytes INTEGER NOT NULL,state INTEGER NOT NULL,danger_type INTEGER NOT NULL,interrupt_reason INTEGER NOT NULL,hash BLOB NOT NULL,end_time INTEGER NOT NULL,opened INTEGER NOT NULL,last_access_time INTEGER NOT NULL,referrer VARCHAR NOT NULL,tab_url VARCHAR NOT NULL,tab_referrer_url VARCHAR NOT NULL,mime_type VARCHAR(255) NOT NULL,original_mime_type VARCHAR(255) NOT NULL);
        CREATE TABLE downloads_url_chains (id INTEGER NOT NULL,chain_index INTEGER NOT NULL,url LONGVARCHAR NOT NULL, PRIMARY KEY (id, chain_index) );
        CREATE INDEX visits_url_index ON visits (url);
        CREATE INDEX visits_from_index ON visits (from_visit);
        CREATE INDEX visits_time_index ON visits (visit_time);
        CREATE INDEX urls_url_index ON urls (url);
        CREATE INDEX keyword_search_terms_index1 ON keyword_search_terms (keyword_id, normalized_term);""",
        ("INSERT INTO meta VALUES (?, ?)", [("mmap_status", "-1"), ("version", "66"), ("last_compatible_version", "16")]),
        *_insert("urls", [{"id": pages[url]["id"], "url": url, "title": pages[url]["title"], "visit_count": pages[url]["visits"], "typed_count": pages[url]["typed"], "last_visit_time": webkit(pages[url]["last"]), "hidden": 0} for url in order]),
    ]
    rows = []
    for number, visit in enumerate(visits, 1):
        kind = visit.get("transition", "link")
        value = kind if isinstance(kind, int) else TRANSITIONS[kind] | _CHAIN | (_ADDRESS_BAR if kind in {"typed", "generated"} else 0)
        # Chromium keeps the flags in a signed 32-bit integer.
        rows.append({"id": number, "url": pages[visit["url"]]["id"], "visit_time": webkit(visit["at"]), "from_visit": visit.get("from_visit", 0), "external_referrer_url": visit.get("external_referrer_url", ""), "transition": value - (1 << 32) if value >= 1 << 31 else value, "segment_id": 0, "visit_duration": int(visit.get("seconds", 0) * 1_000_000)})
    script += _insert("visits", rows)
    script += _insert("keyword_search_terms", [{"keyword_id": 2, "url_id": pages[item["url"]]["id"], "term": item["term"], "normalized_term": item["term"].lower()} for item in searches])
    saved, chains = [], []
    for number, item in enumerate(downloads, 1):
        state, size = item.get("state", "complete"), item["size"]
        digest = hashlib.sha256(f"{number}/{item['path']}".encode()).hexdigest()
        saved.append({
            "id": number, "guid": f"{digest[:8]}-{digest[8:12]}-4{digest[13:16]}-8{digest[17:20]}-{digest[20:32]}", "current_path": item["path"] if state == "complete" else f"{item['path']}.crdownload", "target_path": item["path"], "start_time": webkit(item["at"]),
            "received_bytes": item.get("received", size), "total_bytes": size, "state": DOWNLOAD_STATES[state], "danger_type": item.get("danger", 0), "interrupt_reason": 0 if state in {"complete", "in_progress"} else 40, "hash": b"", "end_time": webkit(item["end"]) if item.get("end") else 0,
            "opened": int(item.get("opened", False)), "last_access_time": webkit(item["accessed"]) if item.get("accessed") else 0, "referrer": item.get("referrer", ""), "tab_url": item.get("tab_url", item.get("referrer", "")), "tab_referrer_url": "", "mime_type": item.get("mime", "application/octet-stream"), "original_mime_type": item.get("mime", "application/octet-stream"),
        })
        chains += [{"id": number, "chain_index": index, "url": url} for index, url in enumerate(item["chain"])]
    return sqlite_file([*script, *_insert("downloads", saved), *_insert("downloads_url_chains", chains), *extra], **options)


def chromium_cookies(cookies: Sequence[Mapping[str, Any]], *, extra: Iterable[Statement] = (), **options) -> Database:
    """The ``Cookies`` database. Each cookie: ``host, name, created`` and optionally ``value, path, expires, used, secure,
    http_only, same_site``. Values must be dummy text; ``encrypted_value`` is always empty."""
    rows = [{
        "creation_utc": webkit(item["created"]), "host_key": item["host"], "top_frame_site_key": "", "name": item["name"], "value": item.get("value", "example-value"), "encrypted_value": b"", "path": item.get("path", "/"), "expires_utc": webkit(item["expires"]) if item.get("expires") else 0,
        "is_secure": int(item.get("secure", True)), "is_httponly": int(item.get("http_only", False)), "last_access_utc": webkit(item.get("used", item["created"])), "has_expires": int(bool(item.get("expires"))), "is_persistent": int(bool(item.get("expires"))),
        "priority": 1, "samesite": item.get("same_site", -1), "source_scheme": 2, "source_port": 443, "last_update_utc": webkit(item.get("updated", item["created"])),
    } for item in cookies]
    script: list[Statement] = [
        """CREATE TABLE meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR);
        CREATE TABLE cookies(creation_utc INTEGER NOT NULL,host_key TEXT NOT NULL,top_frame_site_key TEXT NOT NULL,name TEXT NOT NULL,value TEXT NOT NULL,encrypted_value BLOB NOT NULL,path TEXT NOT NULL,expires_utc INTEGER NOT NULL,is_secure INTEGER NOT NULL,is_httponly INTEGER NOT NULL,last_access_utc INTEGER NOT NULL,has_expires INTEGER NOT NULL,is_persistent INTEGER NOT NULL,priority INTEGER NOT NULL,samesite INTEGER NOT NULL,source_scheme INTEGER NOT NULL,source_port INTEGER NOT NULL,last_update_utc INTEGER NOT NULL);
        CREATE UNIQUE INDEX cookies_unique_index ON cookies(host_key, top_frame_site_key, name, path, source_scheme, source_port);""",
        ("INSERT INTO meta VALUES (?, ?)", [("version", "21"), ("last_compatible_version", "21")]),
    ]
    return sqlite_file([*script, *_insert("cookies", rows), *extra], **options)


FIREFOX_VISITS = {"link": 1, "typed": 2, "bookmark": 3, "embed": 4, "redirect_permanent": 5, "redirect_temporary": 6, "download": 7, "framed_link": 8, "reload": 9}


def firefox_places(visits: Sequence[Mapping[str, Any]], *, extra: Iterable[Statement] = (), **options) -> Database:
    """Firefox ``places.sqlite``. ``visits`` as for ``chromium_history``; ``transition`` is a key of ``FIREFOX_VISITS``."""
    order, pages = _pages(visits)
    places = []
    for url in order:
        host = url.split("//", 1)[-1].split("/", 1)[0].split(":")[0]
        guid = hashlib.sha256(url.encode()).hexdigest()[:12]
        places.append({"id": pages[url]["id"], "url": url, "title": pages[url]["title"] or None, "rev_host": f"{host[::-1]}.", "visit_count": pages[url]["visits"], "hidden": 0, "typed": int(pages[url]["typed"] > 0), "frecency": 100 * pages[url]["visits"], "last_visit_date": micros(pages[url]["last"]), "guid": guid})
    rows = [{"id": number, "from_visit": visit.get("from_visit", 0), "place_id": pages[visit["url"]]["id"], "visit_date": micros(visit["at"]), "visit_type": FIREFOX_VISITS[visit.get("transition", "link")], "session": 0} for number, visit in enumerate(visits, 1)]
    script: list[Statement] = [
        """CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url LONGVARCHAR, title LONGVARCHAR, rev_host LONGVARCHAR, visit_count INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0 NOT NULL, typed INTEGER DEFAULT 0 NOT NULL, frecency INTEGER DEFAULT -1 NOT NULL, last_visit_date INTEGER , guid TEXT);
        CREATE TABLE moz_historyvisits (id INTEGER PRIMARY KEY, from_visit INTEGER, place_id INTEGER, visit_date INTEGER, visit_type INTEGER, session INTEGER);
        CREATE INDEX moz_places_lastvisitdateindex ON moz_places (last_visit_date);
        CREATE INDEX moz_historyvisits_placedateindex ON moz_historyvisits (place_id, visit_date);
        CREATE INDEX moz_historyvisits_dateindex ON moz_historyvisits (visit_date);
        CREATE UNIQUE INDEX moz_places_guid_uniqueindex ON moz_places (guid);""",
        *_insert("moz_places", places), *_insert("moz_historyvisits", rows),
    ]
    return sqlite_file([*script, *extra], **{"user_version": 77, **options})


# -- messages and contacts -----------------------------------------------------------------------------------------------
SMS_BOXES = {"inbox": 1, "sent": 2, "draft": 3, "outbox": 4, "failed": 5}


def android_sms(messages: Sequence[Mapping[str, Any]], *, extra: Iterable[Statement] = (), **options) -> Database:
    """Android ``mmssms.db``. Each message: ``address, body, at`` (time on the device) and optionally ``box`` (a key of
    ``SMS_BOXES``), ``sent`` (time stated by the network, incoming messages only) and ``read``."""
    threads: dict[str, dict[str, Any]] = {}
    rows = []
    for number, item in enumerate(messages, 1):
        thread = threads.setdefault(item["address"], {"id": len(threads) + 1, "count": 0, "read": 1})
        box, read = SMS_BOXES[item.get("box", "inbox")], int(item.get("read", True))
        thread.update(count=thread["count"] + 1, last=item, read=min(thread["read"], read))
        rows.append({"_id": number, "thread_id": thread["id"], "address": item["address"], "person": None, "date": unix_ms(item["at"]), "date_sent": unix_ms(item.get("sent", item["at"])) if box == 1 else 0, "protocol": 0 if box == 1 else None, "read": read, "status": -1, "type": box, "body": item["body"], "service_center": None, "locked": 0, "seen": 1})
    script: list[Statement] = [
        """CREATE TABLE android_metadata (locale TEXT);
        INSERT INTO android_metadata VALUES ('en_US');
        CREATE TABLE canonical_addresses (_id INTEGER PRIMARY KEY AUTOINCREMENT,address TEXT);
        CREATE TABLE threads (_id INTEGER PRIMARY KEY AUTOINCREMENT,date INTEGER DEFAULT 0,message_count INTEGER DEFAULT 0,recipient_ids TEXT,snippet TEXT,snippet_cs INTEGER DEFAULT 0,read INTEGER DEFAULT 1,archived INTEGER DEFAULT 0,type INTEGER DEFAULT 0,error INTEGER DEFAULT 0,has_attachment INTEGER DEFAULT 0);
        CREATE TABLE sms (_id INTEGER PRIMARY KEY,thread_id INTEGER,address TEXT,person INTEGER,date INTEGER,date_sent INTEGER DEFAULT 0,protocol INTEGER,read INTEGER DEFAULT 0,status INTEGER DEFAULT -1,type INTEGER,body TEXT,service_center TEXT,locked INTEGER DEFAULT 0,seen INTEGER DEFAULT 0);
        CREATE INDEX typeThreadIdIndex ON sms (type, thread_id);""",
        *_insert("canonical_addresses", [{"_id": thread["id"], "address": address} for address, thread in threads.items()]),
        *_insert("threads", [{"_id": thread["id"], "date": unix_ms(thread["last"]["at"]), "message_count": thread["count"], "recipient_ids": str(thread["id"]), "snippet": thread["last"]["body"], "read": thread["read"]} for thread in threads.values()]),
        *_insert("sms", rows),
    ]
    return sqlite_file([*script, *extra], **{"user_version": 67, **options})


def android_contacts(contacts: Sequence[Mapping[str, Any]], *, calls: Sequence[Mapping[str, Any]] = (), extra: Iterable[Statement] = (), **options) -> Database:
    """A small Android ``contacts2.db``. Contacts: ``name`` and optionally ``phone, email, deleted``. Calls: ``number, at,
    seconds, kind`` (1 incoming, 2 outgoing, 3 missed) and optionally ``name``; newer devices keep them in ``calllog.db``."""
    kinds = {"name": "vnd.android.cursor.item/name", "phone": "vnd.android.cursor.item/phone_v2", "email": "vnd.android.cursor.item/email_v2"}
    numbers = {kind: index for index, kind in enumerate(kinds, 1)}
    data = [{"mimetype_id": numbers[kind], "raw_contact_id": number, "is_primary": 0, "data1": item[kind], "data2": None if kind == "name" else "2"} for number, item in enumerate(contacts, 1) for kind in kinds if item.get(kind)]
    script: list[Statement] = [
        """CREATE TABLE android_metadata (locale TEXT);
        INSERT INTO android_metadata VALUES ('en_US');
        CREATE TABLE raw_contacts (_id INTEGER PRIMARY KEY AUTOINCREMENT,account_id INTEGER,sourceid TEXT,version INTEGER NOT NULL DEFAULT 1,dirty INTEGER NOT NULL DEFAULT 0,deleted INTEGER NOT NULL DEFAULT 0,contact_id INTEGER,starred INTEGER NOT NULL DEFAULT 0,display_name TEXT);
        CREATE TABLE mimetypes (_id INTEGER PRIMARY KEY AUTOINCREMENT,mimetype TEXT NOT NULL);
        CREATE TABLE data (_id INTEGER PRIMARY KEY AUTOINCREMENT,mimetype_id INTEGER REFERENCES mimetypes(_id) NOT NULL,raw_contact_id INTEGER REFERENCES raw_contacts(_id) NOT NULL,is_primary INTEGER NOT NULL DEFAULT 0,data1 TEXT,data2 TEXT,data3 TEXT);
        CREATE TABLE calls (_id INTEGER PRIMARY KEY AUTOINCREMENT,number TEXT,date INTEGER,duration INTEGER,type INTEGER,new INTEGER,name TEXT,is_read INTEGER);""",
        *_insert("raw_contacts", [{"_id": number, "account_id": 1, "deleted": int(item.get("deleted", False)), "contact_id": number, "display_name": item["name"]} for number, item in enumerate(contacts, 1)]),
        ("INSERT INTO mimetypes VALUES (?, ?)", [(number, kinds[kind]) for kind, number in numbers.items()]),
        *_insert("data", data),
        *_insert("calls", [{"number": item["number"], "date": unix_ms(item["at"]), "duration": item.get("seconds", 0), "type": item.get("kind", 1), "new": 0, "name": item.get("name"), "is_read": 1} for item in calls]),
    ]
    return sqlite_file([*script, *extra], **{"user_version": 1700, **options})


def messenger(threads: Sequence[Mapping[str, Any]], messages: Sequence[Mapping[str, Any]], *, attachments: Sequence[Mapping[str, Any]] = (), extra: Iterable[Statement] = (), **options) -> Database:
    """The database of the fictional messenger Kanal (package ``example.kanal.chat``), with times in Unix milliseconds.

    ``threads``: ``title, at`` and optionally ``kind``. ``messages``: ``thread`` (id, counted from 1)``, sender, body, sent``
    and optionally ``received, read, deleted`` (the flag the application sets when a user hides a message).
    ``attachments``: ``message`` (id)``, name, mime, data`` and optionally ``path``; only size and SHA-256 are stored.
    """
    moment = lambda value: unix_ms(value) if value else None  # noqa: E731
    script: list[Statement] = [
        """CREATE TABLE threads (id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'direct', created_at INTEGER NOT NULL);
        CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id INTEGER NOT NULL REFERENCES threads(id), sender TEXT NOT NULL, body TEXT, sent_at INTEGER NOT NULL, received_at INTEGER, read_at INTEGER, deleted INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE attachments (id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL REFERENCES messages(id), file_name TEXT NOT NULL, mime_type TEXT, size INTEGER, sha256 TEXT, path TEXT);
        CREATE INDEX messages_by_thread ON messages (thread_id, sent_at);""",
        *_insert("threads", [{"id": number, "title": item["title"], "kind": item.get("kind", "direct"), "created_at": unix_ms(item["at"])} for number, item in enumerate(threads, 1)]),
        *_insert("messages", [{"id": number, "thread_id": item["thread"], "sender": item["sender"], "body": item["body"], "sent_at": unix_ms(item["sent"]), "received_at": moment(item.get("received")), "read_at": moment(item.get("read")), "deleted": int(item.get("deleted", False))} for number, item in enumerate(messages, 1)]),
        *_insert("attachments", [{"id": number, "message_id": item["message"], "file_name": item["name"], "mime_type": item["mime"], "size": len(item["data"]), "sha256": hashlib.sha256(item["data"]).hexdigest(), "path": item.get("path", f"files/attachments/{item['name']}")} for number, item in enumerate(attachments, 1)]),
    ]
    return sqlite_file([*script, *extra], **{"user_version": 12, **options})


def ios_sms(messages: Sequence[Mapping[str, Any]], *, extra: Iterable[Statement] = (), **options) -> Database:
    """iOS ``sms.db`` with dates in Mac absolute nanoseconds. Each message: ``address, text, at, sent`` (True when the
    owner sent it) and optionally ``service`` (``iMessage`` or ``SMS``)``, read, delivered``."""
    handles: dict[tuple[str, str], int] = {}
    rows, joins = [], []
    for number, item in enumerate(messages, 1):
        service = item.get("service", "iMessage")
        handle = handles.setdefault((item["address"], service), len(handles) + 1)
        guid, sent = hashlib.sha256(f"{number}/{item['address']}".encode()).hexdigest().upper(), bool(item.get("sent"))
        rows.append({"ROWID": number, "guid": f"{guid[:8]}-{guid[8:12]}-4{guid[13:16]}-A{guid[17:20]}-{guid[20:32]}", "text": item["text"], "handle_id": handle, "service": service, "date": cocoa_ns(item["at"]), "date_read": cocoa_ns(item["read"]) if item.get("read") else 0, "date_delivered": cocoa_ns(item["delivered"]) if item.get("delivered") else 0,
                     "is_delivered": int(bool(item.get("delivered")) or not sent), "is_from_me": int(sent), "is_read": int(bool(item.get("read"))), "is_sent": int(sent), "cache_has_attachments": 0})
        joins.append({"chat_id": handle, "message_id": number, "message_date": cocoa_ns(item["at"])})
    script: list[Statement] = [
        """CREATE TABLE _SqliteDatabaseProperties (key TEXT, value TEXT, UNIQUE(key));
        INSERT INTO _SqliteDatabaseProperties VALUES ('_ClientVersion', '18026'), ('counter_in_all', '0');
        CREATE TABLE message (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, text TEXT, handle_id INTEGER DEFAULT 0, attributedBody BLOB, service TEXT, date INTEGER, date_read INTEGER, date_delivered INTEGER, is_delivered INTEGER DEFAULT 0, is_from_me INTEGER DEFAULT 0, is_read INTEGER DEFAULT 0, is_sent INTEGER DEFAULT 0, cache_has_attachments INTEGER DEFAULT 0);
        CREATE TABLE handle (ROWID INTEGER PRIMARY KEY AUTOINCREMENT UNIQUE, id TEXT NOT NULL, country TEXT, service TEXT NOT NULL, uncanonicalized_id TEXT, UNIQUE (id, service) );
        CREATE TABLE chat (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, style INTEGER, state INTEGER, chat_identifier TEXT, service_name TEXT, display_name TEXT, is_archived INTEGER DEFAULT 0);
        CREATE TABLE chat_message_join (chat_id INTEGER REFERENCES chat (ROWID) ON DELETE CASCADE, message_id INTEGER REFERENCES message (ROWID) ON DELETE CASCADE, message_date INTEGER DEFAULT 0, PRIMARY KEY (chat_id, message_id));
        CREATE TABLE chat_handle_join (chat_id INTEGER REFERENCES chat (ROWID) ON DELETE CASCADE, handle_id INTEGER REFERENCES handle (ROWID) ON DELETE CASCADE, UNIQUE(chat_id, handle_id));
        CREATE INDEX message_idx_handle ON message(handle_id, date);""",
        *_insert("handle", [{"ROWID": number, "id": address, "country": "us", "service": service, "uncanonicalized_id": None} for (address, service), number in handles.items()]),
        *_insert("chat", [{"ROWID": number, "guid": f"{service};-;{address}", "style": 45, "state": 3, "chat_identifier": address, "service_name": service, "display_name": ""} for (address, service), number in handles.items()]),
        *_insert("chat_handle_join", [{"chat_id": number, "handle_id": number} for number in handles.values()]),
        *_insert("message", rows), *_insert("chat_message_join", joins),
    ]
    return sqlite_file([*script, *extra], **options)


# -- property lists ------------------------------------------------------------------------------------------------------
def _plain_dates(value: Any) -> Any:
    """plistlib wants naive UTC datetimes."""
    if isinstance(value, dt.datetime):
        return value.astimezone(UTC).replace(tzinfo=None) if value.tzinfo else value
    if isinstance(value, Mapping):
        return {key: _plain_dates(item) for key, item in value.items()}
    return [_plain_dates(item) for item in value] if isinstance(value, (list, tuple)) else value


def plist(value: Any) -> bytes:
    """XML property list. Datetimes are stored in whole seconds, as the format defines."""
    return plistlib.dumps(_plain_dates(value), fmt=plistlib.FMT_XML, sort_keys=False)


def bplist(value: Any) -> bytes:
    """Binary property list."""
    return plistlib.dumps(_plain_dates(value), fmt=plistlib.FMT_BINARY, sort_keys=False)


@dataclasses.dataclass(frozen=True)
class Instance:
    """An object of an application class inside a keyed archive. Numbers and booleans are stored in place."""

    name: str
    fields: Mapping[str, Any]


def archive(root: Any) -> bytes:
    """A binary property list as NSKeyedArchiver writes it: every object once in ``$objects``, connected by number."""
    objects: list[Any] = ["$null"]
    classes: dict[str, plistlib.UID] = {}

    def class_of(name: str, *parents: str) -> plistlib.UID:
        if name not in classes:
            objects.append({"$classname": name, "$classes": [name, *parents, "NSObject"]})
            classes[name] = plistlib.UID(len(objects) - 1)
        return classes[name]

    def add(value: Any) -> plistlib.UID:
        if value is None:
            return plistlib.UID(0)
        slot = len(objects)
        objects.append(None)
        if isinstance(value, Instance):
            fields = {key: item if isinstance(item, (bool, int, float)) else add(item) for key, item in value.fields.items()}
            objects[slot] = {**fields, "$class": class_of(value.name)}
        elif isinstance(value, dt.datetime):
            objects[slot] = {"NS.time": cocoa(value), "$class": class_of("NSDate")}
        elif isinstance(value, Mapping):
            objects[slot] = {"NS.keys": [add(key) for key in value], "NS.objects": [add(item) for item in value.values()], "$class": class_of("NSDictionary")}
        elif isinstance(value, (list, tuple)):
            objects[slot] = {"NS.objects": [add(item) for item in value], "$class": class_of("NSArray")}
        else:
            objects[slot] = value
        return plistlib.UID(slot)

    top = {"root": add(root)}
    return plistlib.dumps({"$version": 100000, "$archiver": "NSKeyedArchiver", "$top": top, "$objects": objects}, fmt=plistlib.FMT_BINARY, sort_keys=False)


def shared_prefs(values: Mapping[str, Any]) -> bytes:
    """An Android ``shared_prefs`` file. Python sets become string sets; whole numbers become ``long`` when they need it."""
    lines = ["<?xml version='1.0' encoding='utf-8' standalone='yes' ?>", "<map>"]
    for key, value in values.items():
        name = quoteattr(key)
        if isinstance(value, bool):
            lines.append(f'    <boolean name={name} value="{str(value).lower()}" />')
        elif isinstance(value, int):
            lines.append(f'    <{"int" if -(1 << 31) <= value < 1 << 31 else "long"} name={name} value="{value}" />')
        elif isinstance(value, float):
            lines.append(f'    <float name={name} value="{value}" />')
        elif isinstance(value, (set, frozenset)):
            lines += [f"    <set name={name}>", *(f"        <string>{escape(item)}</string>" for item in sorted(value)), "    </set>"]
        elif value is None:
            lines.append(f"    <null name={name} />")
        else:
            lines.append(f"    <string name={name}>{escape(value)}</string>")
    return ("\n".join([*lines, "</map>"]) + "\n").encode()


# -- mobile backups ------------------------------------------------------------------------------------------------------
def android_backup(files: Mapping[str, bytes], *, app: str = "example.kanal.chat", moment: dt.datetime, times: Mapping[str, dt.datetime] | None = None, version_code: int = 1, sdk: int = 34, installer: str = "", uid: int = 10234, compress: bool = True) -> bytes:
    """An unencrypted Android backup as ``adb backup`` writes it.

    ``files`` maps names inside the application's part to contents: ``db/kanal.db``, ``sp/settings.xml``, ``f/notes.txt``,
    ``ef/photo.jpg``. Names that start with ``shared/`` go to the shared storage part. ``times`` overrides ``moment``.
    """
    # The signature line is a certificate in hex on a real device; this one only says that it is not real.
    manifest = "\n".join(["1", app, str(version_code), str(sdk), installer, "0", "1", b"SYNTHETIC CERTIFICATE".hex()]) + "\n"
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.PAX_FORMAT) as tar:
        def add(name: str, data: bytes, mode: int, when: dt.datetime) -> None:
            info = tarfile.TarInfo(name)
            info.size, info.mode, info.mtime, info.uid, info.gid = len(data), mode, unix(when), uid, uid
            tar.addfile(info, io.BytesIO(data))

        add(f"apps/{app}/_manifest", manifest.encode(), 0o600, moment)
        for name, data in files.items():
            add(name if name.startswith("shared/") else f"apps/{app}/{name}", data, 0o600 if name.startswith("sp/") else 0o660, (times or {}).get(name, moment))
    body = buffer.getvalue()
    return b"ANDROID BACKUP\n5\n" + (b"1\nnone\n" + zlib.compress(body, 9) if compress else b"0\nnone\n" + body)


@dataclasses.dataclass(frozen=True)
class BackupFile:
    """One item of an iTunes/Finder backup. ``data=None`` makes a directory; ``listed_only`` leaves the file out of the
    backup folder although the index names it."""

    domain: str
    path: str
    data: bytes | None
    modified: dt.datetime
    created: dt.datetime | None = None
    changed: dt.datetime | None = None
    mode: int = 0o644
    protection: int = 3
    listed_only: bool = False


def ios_file_id(domain: str, path: str) -> str:
    return hashlib.sha1(f"{domain}-{path}".encode()).hexdigest()


def ios_backup(domain_files: Iterable[BackupFile], *, moment: dt.datetime, device_name: str = "Demo iPhone", product_type: str = "iPhone14,5", product_version: str = "18.3.1", build: str = "22D72", apps: Sequence[str] = ("example.kanal.chat",), folder: str = "", passcode: bool = True, **options) -> dict[str, bytes]:
    """The files of an unencrypted iTunes/Finder backup as ``{path: bytes}``, ready for ``documents.make_zip``.

    ``folder`` is a path in front of every name, for example the device identifier with a slash. ``options`` go to
    ``sqlite_file`` for ``Manifest.db``.
    """
    items = list(domain_files)
    identity = hashlib.sha256(device_name.encode()).hexdigest().upper()
    # A made-up identifier in the usual form; the first group is not a real chip number.
    udid, guid = f"00000000-{identity[:16]}", identity[16:48]
    rows, stored = [], {}
    for number, item in enumerate(items, 1):
        file_id, directory = ios_file_id(item.domain, item.path), item.data is None
        meta = Instance("MBFile", {
            "LastModified": unix(item.modified), "Flags": 0, "GroupID": 501, "LastStatusChange": unix(item.changed or item.modified), "UserID": 501, "Birth": unix(item.created or item.modified), "Size": 0 if directory else len(item.data), "InodeNumber": 4_200_000 + number,
            "ProtectionClass": 0 if directory else item.protection, "Mode": (0o040000 | (0o755 if item.mode == 0o644 else item.mode)) if directory else 0o100000 | item.mode, "RelativePath": item.path,
        })
        rows.append({"fileID": file_id, "domain": item.domain, "relativePath": item.path, "flags": 2 if directory else 1, "file": archive(meta)})
        if not directory and not item.listed_only:
            stored[f"{file_id[:2]}/{file_id}"] = item.data
    index = sqlite_file([
        """CREATE TABLE Files (fileID TEXT PRIMARY KEY, domain TEXT, relativePath TEXT, flags INTEGER, file BLOB);
        CREATE TABLE Properties (key TEXT PRIMARY KEY, value BLOB);
        CREATE INDEX FilesDomainIdx ON Files(domain);
        CREATE INDEX FilesRelativePathIdx ON Files(relativePath);
        CREATE INDEX FilesFlagsIdx ON Files(flags);""",
        *_insert("Files", rows),
    ], **options)
    product = {"iPhone14,5": "iPhone 13"}.get(product_type, product_type)
    head = {
        "Info.plist": plist({"Build Version": build, "Device Name": device_name, "Display Name": device_name, "GUID": guid, "Installed Applications": list(apps), "Last Backup Date": moment, "Product Name": product, "Product Type": product_type, "Product Version": product_version, "Serial Number": "SYNTHETIC001", "Target Identifier": udid, "Target Type": "Device", "Unique Identifier": udid.upper(), "iTunes Version": "12.13.4"}),
        "Manifest.plist": bplist({"Applications": {name: {"CFBundleIdentifier": name, "CFBundleVersion": "412"} for name in apps}, "BackupKeyBag": b"SYNTHETIC KEY BAG", "Date": moment, "IsEncrypted": False, "Lockdown": {"BuildVersion": build, "DeviceName": device_name, "ProductType": product_type, "ProductVersion": product_version, "UniqueDeviceID": udid}, "SystemDomainsVersion": "24.0", "Version": "10.0", "WasPasscodeSet": passcode}),
        "Status.plist": bplist({"BackupState": "new", "Date": moment, "IsFullBackup": True, "SnapshotState": "finished", "UUID": f"{guid[:8]}-{guid[8:12]}-{guid[12:16]}-{guid[16:20]}-{guid[20:32]}", "Version": "3.3"}),
        "Manifest.db": index.main,
    }
    return {f"{folder}{name}": data for name, data in {**head, **stored}.items()}
