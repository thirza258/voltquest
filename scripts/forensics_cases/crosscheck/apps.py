"""Writes application-data samples and records what other tools read from them.

- SQLite: every row of every table through Python's sqlite3, with and without the log files, also for damaged and cut
  logs. The macOS ``sqlite3`` program checks integrity, creates the databases that our writer did not make, and recovers a
  dropped table with ``.recover``. SQLite Dissect (DoD Cyber Crime Center) lists log frames and carves deleted rows.
- Property lists: plistlib, ``plutil``, ``nska_deserialize`` and Foundation (``osascript``) for keyed archives.
- Backups: zlib with tarfile and ``bsdtar`` for the Android backup, ``shasum`` for the file names of the iOS backup.

Run on macOS in a scratch environment that has sqlite_dissect and nska_deserialize:
    <venv>/bin/python scripts/forensics_cases/crosscheck/apps.py
"""

from __future__ import annotations

import csv
import datetime as dt
import gzip
import hashlib
import importlib.metadata
import io
import json
import plistlib
import random
import sqlite3
import struct
import subprocess
import sys
import tarfile
import tempfile
import unicodedata
import warnings
import xml.etree.ElementTree as ElementTree
import zipfile
import zlib
from pathlib import Path

import nska_deserialize

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
from sqlite_dissect.file.wal.wal import WriteAheadLog  # noqa: E402

from forensics_cases.lib import apps  # noqa: E402
from forensics_cases.lib.clock import UTC, at, later  # noqa: E402
from forensics_cases.lib.documents import make_zip  # noqa: E402

OUT = ROOT / "golden" / "apps"
START = at("2026-03-02 08:00:00")
WORDS = "harbor invoice crane schedule tide manifest cargo pilot dock berth anchor rope signal lantern chart".split()


def tool(*command: str, data: bytes | None = None) -> str:
    return subprocess.run(command, input=data, capture_output=True, check=True).stdout.decode()


def save(name: str, data: bytes) -> None:
    """Databases are stored compressed: they are large, and the repository ignores ``*.db`` files."""
    if ".db" in name or name.endswith(".sqlite"):
        (OUT / f"{name}.gz").write_bytes(gzip.compress(data, 9, mtime=0))
    else:
        (OUT / name).write_bytes(data)


# -- samples --------------------------------------------------------------------------------------------------------------
def history() -> apps.Database:
    site = "https://intranet.harbor.example"
    visits = [{"url": f"{site}/{WORDS[i % 9]}", "title": f"{WORDS[i % 9].title()} - Harbor intranet", "at": later(START, minutes=3 * i, microseconds=123456 + i), "transition": ["link", "typed", "reload", "form"][i % 4], "from_visit": i if i % 4 == 0 else 0, "seconds": 20 + i} for i in range(36)]
    visits.append({"url": "https://search.example/?q=tide+table", "title": "tide table", "at": later(START, hours=3), "transition": "generated"})
    visits.append({"url": "https://files.example/get", "title": "", "at": later(START, hours=3, minutes=2), "transition": 0x80000000 | 0x20000000, "from_visit": 37})
    downloads = [
        {"path": "C:\\Users\\dina\\Downloads\\tides.pdf", "chain": ["https://files.example/get", "https://cdn.files.example/tides.pdf"], "at": later(START, hours=3, minutes=3), "end": later(START, hours=3, minutes=3, seconds=4), "size": 48213, "mime": "application/pdf", "referrer": "https://files.example/", "opened": True},
        {"path": "C:\\Users\\dina\\Downloads\\chart.zip", "chain": ["https://files.example/chart.zip"], "at": later(START, hours=3, minutes=9), "size": 9000000, "received": 1200000, "state": "cancelled", "mime": "application/zip"},
    ]
    return apps.chromium_history(visits, downloads=downloads, searches=[{"term": "Tide Table", "url": "https://search.example/?q=tide+table"}], deletes=["DELETE FROM visits WHERE id IN (5, 6, 21)", "DELETE FROM urls WHERE id = 4"])


def cookies() -> apps.Database:
    return apps.chromium_cookies([{"host": f".{word}.example", "name": f"session_{i}", "created": later(START, minutes=i, microseconds=77), "expires": later(START, days=30 + i) if i % 2 else None, "used": later(START, hours=i), "http_only": i % 3 == 0} for i, word in enumerate(WORDS)], deletes=["DELETE FROM cookies WHERE name = 'session_4'"])


def places() -> apps.Database:
    return apps.firefox_places([{"url": f"https://{WORDS[i % 6]}.example/", "title": f"{WORDS[i % 6]} page", "at": later(START, minutes=7 * i, microseconds=501), "transition": ["link", "typed", "bookmark", "redirect_temporary"][i % 4], "from_visit": max(0, i - 1) if i % 4 == 0 else 0} for i in range(20)], deletes=["DELETE FROM moz_historyvisits WHERE id BETWEEN 8 AND 10"])


def sms() -> apps.Database:
    return apps.android_sms([{"address": ["+12025550143", "+12025550178", "HARBOR"][i % 3], "body": f"{' '.join(WORDS[i % 7:i % 7 + 4])} no {i}", "at": later(START, minutes=11 * i), "sent": later(START, minutes=11 * i, seconds=-3), "box": "sent" if i % 5 == 0 and i % 3 != 2 else "inbox", "read": i % 4 != 0} for i in range(24)], deletes=["DELETE FROM sms WHERE _id IN (7, 8)"])


def contacts() -> apps.Database:
    return apps.android_contacts([{"name": "Dina Example", "phone": "+12025550143", "email": "dina@harbor.example"}, {"name": "Raka Example", "phone": "+12025550178"}, {"name": "Old Pilot", "phone": "+12025550199", "deleted": True}], calls=[{"number": "+12025550143", "at": later(START, minutes=5), "seconds": 63, "kind": 1, "name": "Dina Example"}, {"number": "+12025550199", "at": later(START, minutes=50), "kind": 3}])


THREADS = [{"title": "Dina", "at": START}, {"title": "Night shift", "at": later(START, minutes=1), "kind": "group"}]


def chat(count: int) -> list[dict]:
    return [{"thread": 1 + i % 2, "sender": ["dina", "raka", "sekar"][i % 3], "body": f"{' '.join(WORDS[(i * 5 + k) % 15] for k in range(3 + i % 9))} #{i}", "sent": later(START, minutes=2 * i), "received": later(START, minutes=2 * i, seconds=1), "read": later(START, minutes=2 * i + 1) if i % 3 else None} for i in range(count)]


def kanal_wal() -> apps.Database:
    """Two generations of the log: the second is shorter, so frames of the first remain behind it."""
    return apps.messenger(THREADS, chat(70), attachments=[{"message": 4, "name": "berth-plan.png", "mime": "image/png", "data": b"plan"}], page_size=1024, journal_mode="wal", deletes=[
        *[f"UPDATE messages SET read_at = {1772440000000 + i} WHERE id = {i}" for i in range(1, 60, 7)], "DELETE FROM messages WHERE id = 12", apps.CHECKPOINT,
        "DELETE FROM messages WHERE id IN (30, 31)", ["UPDATE messages SET body = 'changed later', deleted = 1 WHERE id = 33", ("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (71, 1, "dina", "only in the log", 1772451111222, 1772451111900, None, 0))],
        "DELETE FROM messages WHERE id = 71",
    ])


def kanal_journal(mode: str) -> apps.Database:
    return apps.messenger(THREADS, chat(50), page_size=1024, journal_mode=mode, deletes=["UPDATE messages SET read_at = NULL WHERE id = 2", "DELETE FROM messages WHERE id BETWEEN 20 AND 24"])


def ios_messages() -> apps.Database:
    return apps.ios_sms([{"address": ["+12025550143", "raka@harbor.example"][i % 2], "text": f"{' '.join(WORDS[i % 9:i % 9 + 3])} {'🙂' if i % 4 == 0 else ''}{i}", "at": later(START, minutes=9 * i, microseconds=250000), "sent": i % 3 == 0, "delivered": later(START, minutes=9 * i, seconds=1) if i % 3 == 0 else None, "read": later(START, minutes=9 * i + 2) if i % 2 else None} for i in range(18)], deletes=["DELETE FROM message WHERE ROWID IN (4, 5)"])


def carving(page_size: int, count: int, gone: int, seed: int, encoding: str = "UTF-8", bulk: bool = False) -> apps.Database:
    """Tables with different row forms and random deletions, to measure what carving finds. ``bulk`` empties one table."""
    pick, script = random.Random(seed), [
        """CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id INTEGER NOT NULL, sender TEXT NOT NULL, body TEXT, sent_at INTEGER NOT NULL, read_at INTEGER, deleted INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE urls(id INTEGER PRIMARY KEY, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL);
        CREATE TABLE readings(name TEXT, amount REAL, note TEXT);
        CREATE TABLE settings(k TEXT PRIMARY KEY, v TEXT, n INTEGER) WITHOUT ROWID;""",
    ]
    text = lambda low, high: " ".join(pick.choices(WORDS, k=pick.randint(low, high)))  # noqa: E731
    for i in range(1, count + 1):
        moment = 1772000000000 + i * 61000
        script += [
            ("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, 0)", (i, pick.randint(1, 5), pick.choice(["dina", "raka", "sekar"]), text(1, 30) if pick.random() > 0.05 else None, moment, None if pick.random() < 0.3 else moment + 5000)),
            ("INSERT INTO urls VALUES (?, ?, ?, ?, ?)", (i, f"https://{pick.choice(WORDS)}.example/{i}", text(3, 3), pick.randint(0, 9), 13416000000000000 + i * 1000003)),
            ("INSERT INTO readings VALUES (?, ?, ?)", (f"{pick.choice(WORDS)} {i}", round(pick.random() * 100, 9) + 0.0001, text(1, 6))),
            ("INSERT INTO settings VALUES (?, ?, ?)", (f"key.{i:04d}", pick.choice(WORDS) * pick.randint(1, 4), pick.randint(0, 99999))),
        ]
    ids = pick.sample(range(1, count + 1), gone)
    change = [sql for i in ids for sql in (f"DELETE FROM messages WHERE id = {i}", f"DELETE FROM urls WHERE id = {i}", f"DELETE FROM readings WHERE rowid = {i}", f"DELETE FROM settings WHERE k = 'key.{i:04d}'")]
    return apps.sqlite_file(script, page_size=page_size, encoding=encoding, deletes=[change, *(["DELETE FROM urls"] if bulk else [])])


FOREIGN = {
    "cli-utf16le.db": """PRAGMA encoding='UTF-16le'; CREATE TABLE "no te"(id INTEGER PRIMARY KEY, body TEXT, n);
        INSERT INTO "no te" VALUES(1,'héllo wörld ✓ 𝄞',1),(2,'日本語',2.5),(3,'',NULL),(-7,'negative rowid',x'00ff');""",
    "cli-utf16be.db": "PRAGMA encoding='UTF-16be'; CREATE TABLE t(a TEXT PRIMARY KEY, b) WITHOUT ROWID; INSERT INTO t VALUES('zeta',1),('alpha',2),('ünï',3),('a/b#c:d@e%f,g',4);",
    "cli-mixed.db": """PRAGMA page_size=512; PRAGMA auto_vacuum=FULL;
        CREATE TABLE types(id INTEGER PRIMARY KEY, i, r REAL, t TEXT, b BLOB, x NUMERIC);
        INSERT INTO types VALUES(1,0,0.0,'',x'',0),(2,1,1.0,'a',x'01',1),(3,-1,-1.5,'b',x'0102',2.5),(4,127,1e300,'c',NULL,'text'),(5,128,NULL,'d',zeroblob(3),NULL),(6,32767,3,'e',NULL,1),(7,32768,4,'f',NULL,1),(8,8388607,5,'g',NULL,1),(9,8388608,6,'h',NULL,1),(10,2147483647,7,'i',NULL,1),(11,2147483648,8,'j',NULL,1),(12,140737488355327,9,'k',NULL,1),(13,140737488355328,10,'l',NULL,1),(14,9223372036854775807,11,'m',NULL,1),(15,-9223372036854775808,12,'n',NULL,1),(16,9007199254740993,13,'o',NULL,1);
        CREATE TABLE long(id INTEGER PRIMARY KEY, body TEXT, raw BLOB);
        WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<60) INSERT INTO long SELECT x, printf('%.*c', x*37, 'a')||x, zeroblob(x*11) FROM c;
        CREATE TABLE pairs(a TEXT, b INTEGER, c TEXT, PRIMARY KEY(b, a)) WITHOUT ROWID;
        WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<300) INSERT INTO pairs SELECT 'k'||(x%17), x, printf('%.*c', x%90, 'q') FROM c;
        CREATE INDEX long_body ON long(body);
        CREATE TABLE added(a INTEGER, b TEXT); INSERT INTO added VALUES(1,'one'),(2,'two');
        ALTER TABLE added ADD COLUMN c TEXT DEFAULT 'later'; ALTER TABLE added ADD COLUMN d REAL DEFAULT 5; ALTER TABLE added ADD COLUMN e INTEGER DEFAULT -3; ALTER TABLE added ADD COLUMN f TEXT DEFAULT 12; ALTER TABLE added ADD COLUMN g;
        INSERT INTO added VALUES(3,'three','now',6,7,'8',9);
        CREATE TABLE gen(a INTEGER, v INTEGER GENERATED ALWAYS AS (a*2) VIRTUAL, s TEXT AS (a||'!') STORED, z TEXT); INSERT INTO gen(a,z) VALUES(4,'zz'),(5,'yy');
        CREATE TABLE "we'ird ""name\"""("select" INTEGER, [group by] TEXT, `tick` , "a,b" VARCHAR(20,3) DEFAULT 'x,y)' CHECK("a,b" <> '('), CONSTRAINT pk PRIMARY KEY("select" DESC)); INSERT INTO "we'ird ""name\""" VALUES(10,'g',3,'p'),(11,'h',4,'q');
        CREATE TABLE quirk(id INTEGER PRIMARY KEY DESC, v); INSERT INTO quirk VALUES(5,'x'),(9,'y');
        CREATE TABLE s(id INTEGER PRIMARY KEY, a ANY, r REAL) STRICT; INSERT INTO s VALUES(1,'1',3),(2,2,4.5),(3,x'00',NULL);
        CREATE VIEW vw AS SELECT * FROM types; CREATE TRIGGER trg AFTER INSERT ON added BEGIN SELECT 1; END;
        CREATE VIRTUAL TABLE fts USING fts5(body); INSERT INTO fts VALUES('hello forensic world');
        CREATE TABLE ctas AS SELECT id, r, t FROM types LIMIT 3;""",
    "cli-64k.db": "PRAGMA page_size=65536; CREATE TABLE t(id INTEGER PRIMARY KEY AUTOINCREMENT, v TEXT); INSERT INTO t(v) VALUES('one'),(printf('%.*c', 70000, 'z')),('three');",
    # Dates as text and as Julian day numbers, the two forms SQLite's own date functions produce.
    "cli-dates.db": "CREATE TABLE log(id INTEGER PRIMARY KEY, created_at TEXT, seen_at REAL, note TEXT); INSERT INTO log VALUES(1,'2026-03-02 09:41:57',2461101.90413194,'text and julian day'),(2,'2026-03-02T10:00:00.250Z',NULL,'zone given');",
}


# -- what SQLite reads -------------------------------------------------------------------------------------------------------
def canon(value):
    """Exact and small: integers as text, REAL as its eight bytes, long values as length and SHA-256."""
    if value is None:
        return None
    if isinstance(value, int):
        return ["i", str(value)]
    if isinstance(value, float):
        return ["r", struct.pack(">d", value).hex()]
    if isinstance(value, bytes):
        return ["b", value.hex()] if len(value) < 60 else ["b", len(value), hashlib.sha256(value).hexdigest()]
    return ["t", value] if len(value) < 60 else ["t", len(value.encode()), hashlib.sha256(value.encode()).hexdigest()]


def digest(value) -> str:
    """SHA-256 of the JSON text, which JavaScript's JSON.stringify writes identically for these values."""
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def quoted(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def dump(files: dict[str, bytes]) -> dict:
    """Every row of every table; long tables as their number of rows and digest. Works on copies, because opening a
    database with a log can change both files."""
    with tempfile.TemporaryDirectory() as checked, tempfile.TemporaryDirectory() as folder:
        for name, data in files.items():
            (Path(checked) / name).write_bytes(data)
            (Path(folder) / name).write_bytes(data)
        first = next(iter(files))
        assert tool("sqlite3", str(Path(checked) / first), "PRAGMA integrity_check;").strip() == "ok"
        connection, out = sqlite3.connect(Path(folder) / first), {}
        for name in [row[0] for row in connection.execute("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'")]:
            # Hidden 2 is a virtual generated column: SQLite computes it, the file does not hold it.
            columns = [row[1] for row in connection.execute(f"PRAGMA table_xinfo({quoted(name)})") if row[6] != 2]
            keyless = connection.execute("SELECT wr FROM pragma_table_list WHERE name = ?", (name,)).fetchone()[0]
            rows = connection.execute(f"SELECT {'NULL' if keyless else '_rowid_'}, {', '.join(map(quoted, columns))} FROM {quoted(name)}{'' if keyless else ' ORDER BY _rowid_'}")
            exact = [[None if row[0] is None else str(row[0]), *map(canon, row[1:])] for row in rows]
            out[name] = {"columns": columns, **({"rows": exact} if len(exact) <= 40 else {"count": len(exact), "sha256": digest(exact)})}
        connection.close()
        return out


def deleted(database: apps.Database) -> list[list]:
    """``[table, key, digest or values, ids]`` of every deleted row. Rows of WITHOUT ROWID tables keep their values,
    because carving returns parts of them and a part cannot be compared with a digest."""
    exact = lambda row: [canon(value) for value in row.values.values()]  # noqa: E731
    return [[row.table, row.key, digest(exact(row))[:16] if isinstance(row.key, int) else exact(row), row.ids] for row in database.removed]


def query(data: bytes, sql: str) -> list[list]:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "copy.db"
        path.write_bytes(data)
        connection = sqlite3.connect(path)
        try:
            return [list(row) for row in connection.execute(sql)]
        finally:
            connection.close()


def dissect_frames(wal: bytes) -> list[list]:
    """``[page, pages after commit, salt 1, salt 2, belongs to the current log]`` per frame."""
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "copy.db-wal"
        path.write_bytes(wal)
        with warnings.catch_warnings():
            # It warns that the log was restarted and that it does not carve the older frames; both are intended here.
            warnings.simplefilter("ignore", RuntimeWarning)
            log = WriteAheadLog(str(path))
        frames = {**log.frames, **log.invalid_frames}
        return [[frames[index].header.page_number, frames[index].header.page_size_after_commit, frames[index].header.salt_1, frames[index].header.salt_2, index in log.frames] for index in sorted(frames)]


def dissect_carve(data: bytes, removed: tuple[apps.Removed, ...], tables: list[str]) -> dict:
    """Which of the deleted rows SQLite Dissect carves completely, with the file offset it reports."""
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "copy.db"
        path.write_bytes(data)
        subprocess.run([sys.executable, "-m", "sqlite_dissect.entrypoint", str(path), "-c", "-f", "-e", "csv", "-d", folder, "-b", ",".join(tables)], capture_output=True, check=False)
        out = {}
        for table in tables:
            with open(Path(folder) / f"copy.db-{table}.csv", newline="") as handle:
                rows = [row for row in csv.DictReader(handle, skipinitialspace=True) if row["Operation"] == "Carved"]
            found = []
            for item in (row for row in removed if row.table == table):
                # The key column is left out: carving loses it with the first bytes of a cell.
                wanted = {key: "" if value is None else str(value) for key, value in item.values.items() if key != "id"}
                places = [int(row["File Offset"]) for row in rows if all(row[key] == value for key, value in wanted.items())]
                if places:
                    found.append([item.key, places])
            out[table] = {"carved": len(rows), "deleted_rows_found": found}
        return out


def recover(data: bytes, fields: int) -> list[list]:
    """Rows that ``.recover`` of the sqlite3 program puts into its lost_and_found table."""
    with tempfile.TemporaryDirectory() as folder:
        path, target = Path(folder) / "copy.db", Path(folder) / "recovered.db"
        path.write_bytes(data)
        tool("sqlite3", str(target), data=tool("sqlite3", str(path), ".recover").encode())
        connection = sqlite3.connect(target)
        rows = connection.execute(f"SELECT pgno, id, {', '.join(f'c{i}' for i in range(fields))} FROM lost_and_found WHERE nfield = {fields} ORDER BY id").fetchall()
        connection.close()
        return [[row[0], row[1], *map(canon, row[2:])] for row in rows]


# -- property lists and backups ----------------------------------------------------------------------------------------------
def nested(value):
    """Typed form of a property list for the comparison with the JavaScript reader."""
    if isinstance(value, plistlib.UID):
        return {"uid": value.data}
    if isinstance(value, dict):
        return {str(key): nested(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [nested(item) for item in value]
    if isinstance(value, dt.datetime):
        whole = value.astimezone(UTC) if value.tzinfo else value.replace(tzinfo=UTC)
        # Foundation stores fractions of a second; three digits are what the workbench shows.
        return whole.strftime("%Y-%m-%dT%H:%M:%S") + (f".{whole.microsecond // 1000:03d}" if whole.microsecond // 1000 else "") + "Z"
    if isinstance(value, bytes):
        return {"bytes": len(value), "hex": value.hex()}
    return str(value) if isinstance(value, int) and not isinstance(value, bool) and abs(value) > 2**53 - 1 else value


SETTINGS = {
    "Account": {"Name": "Dina Example", "Identifier": "dina@harbor.example"}, "Badge Count": 7, "Big": 2**63 - 1, "Huge": 2**64 - 1, "Negative": -42, "Ratio": 0.25, "Whole": 3.0, "Enabled": True, "Hidden": False, "Last Sync": START, "lastBackupAt": 1772440215,
    "Token": bytes(range(40)), "Folders": ["Inbox", "Archive/2026", {"Name": "Übersee ✓", "Unread": 0}], "Empty": [], "Slash/Key#1:x": "escaped", "Nested": apps.bplist({"inner": [1, 2, {"deep": START}]}),
}
ARCHIVE = {"title": "Night shift", "members": ["dina", "raka"], "created": later(START, seconds=5), "draft": apps.Instance("KanalDraft", {"body": "tide at six", "length": 11, "pinned": True, "edited": later(START, seconds=9), "raw": b"\x01\x02"}), "none": None}
# Made by Apple's own archiver, so class names and layout are not ours.
FOUNDATION = """
ObjC.import('Foundation');
const date = $.NSDate.dateWithTimeIntervalSince1970(1772438400);
const data = $('abc').dataUsingEncoding($.NSUTF8StringEncoding);
const inner = $.NSMutableDictionary.dictionary;
inner.setObjectForKey($('sunrise'), $('tide'));
const root = $.NSMutableDictionary.dictionary;
root.setObjectForKey($.NSArray.arrayWithArray($(['one', 'two', 3])), $('list'));
root.setObjectForKey(date, $('when')); root.setObjectForKey($.NSDate.dateWithTimeIntervalSince1970(1772438400.25), $('edited')); root.setObjectForKey(data, $('data')); root.setObjectForKey(inner, $('inner'));
root.setObjectForKey($.NSURL.URLWithString($('https://harbor.example/tide')), $('link'));
root.setObjectForKey($.NSUUID.alloc.initWithUUIDString($('6F1C2D3E-4A5B-4C6D-8E7F-A0B1C2D3E4F5')), $('uuid'));
root.setObjectForKey($.NSSet.setWithObject($('only')), $('set')); root.setObjectForKey($.NSNumber.numberWithDouble(1.5), $('ratio')); root.setObjectForKey($.NSNull.null, $('nothing'));
const error = $(); const archived = $.NSKeyedArchiver.archivedDataWithRootObjectRequiringSecureCodingError(root, false, error);
archived.base64EncodedStringWithOptions(0).js;
"""


def readings(data: bytes) -> dict:
    """plistlib and plutil have to agree before the reading is stored."""
    mine = nested(plistlib.loads(data))
    converted = plistlib.loads(tool("plutil", "-convert", "xml1", "-o", "-", "-", data=data).encode())
    # plutil writes unsigned 64-bit numbers that XML property lists cannot hold as negative ones, so that key is left out.
    theirs = nested(converted)
    for value in (mine, theirs):
        value.pop("Huge", None) if isinstance(value, dict) else None
    assert mine == theirs, "plutil reads something else"
    return nested(plistlib.loads(data))


def property_lists() -> dict:
    samples = {"settings.plist": apps.plist({key: value for key, value in SETTINGS.items() if key != "Huge"}), "settings-binary.plist": apps.bplist(SETTINGS)}
    samples["settings-plutil.plist"] = subprocess.run(["plutil", "-convert", "binary1", "-o", "-", "-"], input=samples["settings.plist"], capture_output=True, check=True).stdout
    archives = {"archive.plist": apps.archive(ARCHIVE), "archive-foundation.plist": plistlib.loads(f"<plist><data>{tool('osascript', '-l', 'JavaScript', '-e', FOUNDATION).strip()}</data></plist>".encode())}
    out = {"plists": {name: readings(data) for name, data in samples.items()}, "archives": {}}
    for name, data in {**samples, **archives}.items():
        save(name, data)
    for name, data in archives.items():
        assert plistlib.loads(data)["$archiver"] == "NSKeyedArchiver"
        out["archives"][name] = {"objects": nested(plistlib.loads(data)["$objects"]), "unwrapped": nested(nska_deserialize.deserialize_plist(io.BytesIO(data)))}
    preferences = apps.shared_prefs({"user_name": "Dina & Raka <night>", "launch_count": 17, "last_sync": 1772440215123, "volume": 0.5, "notifications": True, "muted": {"thread-2", "thread-9"}})
    save("prefs.xml", preferences)
    out["preferences"] = [[item.tag, item.get("name"), item.get("value") if item.get("value") is not None else item.text if not len(item) else [child.text for child in item]] for item in ElementTree.fromstring(preferences)]
    return out


def android() -> dict:
    database = kanal_wal()
    files = {**{f"db/{name}": data for name, data in database.files("kanal.db").items()}, "sp/settings.xml": apps.shared_prefs({"user_name": "Dina", "last_sync": 1772440215123}), "f/drafts/note.txt": "tide at six\n".encode(), "ef/Übersee.txt": b"export", "shared/0/Download/tides.pdf": b"%PDF-1.4 sample", f"f/{'long-folder-name/' * 8}deep.bin": bytes(700)}
    out = {}
    for name, compress in (("kanal.ab", True), ("kanal-plain.ab", False)):
        data = apps.android_backup(files if compress else {"f/a.txt": b"a"}, moment=START, version_code=412, times={"f/drafts/note.txt": later(START, minutes=-90)}, compress=compress)
        save(name, data)
        lines = data.split(b"\n", 4)
        body = zlib.decompress(lines[4]) if lines[2] == b"1" else lines[4]
        with tarfile.open(fileobj=io.BytesIO(body)) as tar:
            members = [[item.name, item.size, item.mode, item.uid, int(item.mtime), hashlib.sha256(tar.extractfile(item).read()).hexdigest()] for item in tar if item.isfile()]
        # LC_ALL makes bsdtar print names outside ASCII; on macOS it splits "Ü" into a letter and a mark.
        listed = subprocess.run(["bsdtar", "-tf", "-"], input=body, capture_output=True, check=True, env={"LC_ALL": "en_US.UTF-8"}).stdout.decode()
        assert unicodedata.normalize("NFC", listed).splitlines() == [member[0] for member in members], "bsdtar lists other names"
        out[name] = {"header": [line.decode() for line in lines[1:4]], "members": members}
    return out


def ios() -> dict:
    items = [
        apps.BackupFile("HomeDomain", "Library/SMS", None, START), apps.BackupFile("HomeDomain", "Library/SMS/sms.db", ios_messages().main, later(START, hours=3), created=later(START, days=-200), changed=later(START, hours=3, seconds=1)),
        apps.BackupFile("AppDomain-example.kanal.chat", "Documents/kanal.db", kanal_journal("delete").main, later(START, hours=2)), apps.BackupFile("AppDomain-example.kanal.chat", "Library/Preferences/example.kanal.chat.plist", apps.bplist({"lastLogin": START}), later(START, minutes=30), mode=0o600),
        apps.BackupFile("CameraRollDomain", "Media/DCIM/100APPLE/IMG_0007.HEIC", b"not included", later(START, minutes=44), listed_only=True),
    ]
    files = apps.ios_backup(items, moment=later(START, hours=5), folder="00000000-DEMO/")
    save("ios-backup.zip", make_zip(sorted(files.items())))
    index, rows = files["00000000-DEMO/Manifest.db"], []
    for file_id, domain, path, flags, blob in query(index, "SELECT fileID, domain, relativePath, flags, file FROM Files ORDER BY rowid"):
        meta = nska_deserialize.deserialize_plist(io.BytesIO(blob))
        digest = tool("shasum", "-a", "1", data=f"{domain}-{path}".encode()).split()[0]
        assert digest == file_id
        rows.append({"id": digest, "domain": domain, "path": path, "flags": flags, "meta": {key: meta[key] for key in ("Size", "Mode", "UserID", "GroupID", "InodeNumber", "ProtectionClass", "Birth", "LastModified", "LastStatusChange", "RelativePath")}, "present": f"00000000-DEMO/{file_id[:2]}/{file_id}" in files})
    for name in ("Info.plist", "Manifest.plist", "Status.plist"):
        tool("plutil", "-lint", "-", data=files[f"00000000-DEMO/{name}"])
    known = {path: tool("shasum", "-a", "1", data=path.encode()).split()[0] for path in ("HomeDomain-Library/SMS/sms.db", "HomeDomain-Library/AddressBook/AddressBook.sqlitedb")}
    with zipfile.ZipFile(OUT / "ios-backup.zip") as archive:
        assert archive.testzip() is None
    return {"files": rows, "known_ids": known, "info": nested(plistlib.loads(files["00000000-DEMO/Info.plist"]))}


# -- everything ------------------------------------------------------------------------------------------------------------
def databases() -> dict:
    out = {"databases": {}, "variants": [], "frames": {}, "times": {}, "removed": {}, "carving": {}}
    own = {"history.db": history(), "cookies.db": cookies(), "places.sqlite": places(), "mmssms.db": sms(), "contacts2.db": contacts(), "sms.db": ios_messages(), "carve-1k.db": carving(1024, 200, 40, 2), "carve-4k.db": carving(4096, 300, 200, 3), "carve-16.db": carving(4096, 120, 14, 6, "UTF-16le"), "carve-bulk.db": carving(1024, 120, 10, 8, bulk=True)}
    # A dropped table leaves whole pages on the freelist; secure_delete overwrites deleted rows with zeros.
    own["dropped.db"] = apps.messenger(THREADS, chat(80), page_size=1024, deletes=["DROP TABLE messages"])
    own["secure.db"] = apps.messenger(THREADS, chat(80), page_size=1024, secure_delete=True, deletes=["DELETE FROM messages WHERE id BETWEEN 20 AND 45"])
    assert not any(row.ids for row in own["secure.db"].removed)
    out["dropped"] = recover(own["dropped.db"].main, 8)
    for name, database in own.items():
        save(name, database.main)
        out["databases"][name] = {"main": dump({name: database.main})}
        out["removed"][name] = deleted(database)
    for name, sql in FOREIGN.items():
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / name
            tool("sqlite3", str(path), data=sql.encode())
            data = path.read_bytes()
        save(name, data)
        out["databases"][name] = {"main": dump({name: data})}

    wal = kanal_wal()
    for name, data in wal.files("kanal.db").items():
        save(name, data)
    out["removed"]["kanal.db"] = deleted(wal)
    out["databases"]["kanal.db"] = {"main": dump({"kanal.db": wal.main}), "wal": dump(wal.files("kanal.db"))}
    out["frames"]["kanal.db-wal"] = dissect_frames(wal.wal)
    # Nothing was ever copied into this main file: it has no tables of its own.
    young = apps.messenger(THREADS, chat(12), page_size=1024, journal_mode="wal", checkpoint=False, deletes=[["DELETE FROM messages WHERE id = 5", "UPDATE messages SET read_at = 1772440000003 WHERE id = 3"]])
    for name, data in young.files("young.db").items():
        save(name, data)
    out["databases"]["young.db"] = {"main": dump({"young.db": young.main}), "wal": dump(young.files("young.db"))}
    out["removed"]["young.db"] = deleted(young)
    step = 24 + 1024
    # A log that ends in the middle of a transaction, one with a changed byte, and one with a changed salt.
    for change in ({"cut": 0}, {"cut": 32}, {"cut": 32 + step * 2}, {"cut": 32 + step * 3 + 100}, {"flip": 32 + step + 24 + 500}, {"flip": 32 + 9}, {"flip": 17}):
        data = bytearray(wal.wal[:change["cut"]] if "cut" in change else wal.wal)
        if "flip" in change:
            data[change["flip"]] ^= 0xFF
        out["variants"].append({**change, "rows": dump({"kanal.db": wal.main, "kanal.db-wal": bytes(data)})})
    for mode in ("persist", "hot"):
        database, name = kanal_journal(mode), f"kanal-{mode}.db"
        for key, data in database.files(name).items():
            save(key, data)
        out["databases"][name] = {"main": dump({name: database.main}), "opened": dump(database.files(name))}
    out["databases"]["kanal-persist.db"]["before"] = dump({"copy.db": kanal_journal_before()})
    for name in ("carve-1k.db", "carve-4k.db", "carve-bulk.db"):
        out["carving"][name] = dissect_carve(own[name].main, own[name].removed, ["messages", "urls", "readings"])

    webkit = "strftime('%Y-%m-%dT%H:%M:%S', {0} / 1000000 - 11644473600, 'unixepoch'), {0} / 1000 - 11644473600000"
    micro = "strftime('%Y-%m-%dT%H:%M:%S', {0} / 1000000, 'unixepoch'), {0} / 1000"
    milli = "strftime('%Y-%m-%dT%H:%M:%S', {0} / 1000, 'unixepoch'), {0}"
    apple = "strftime('%Y-%m-%dT%H:%M:%S', {0} / 1000000000 + 978307200, 'unixepoch'), {0} / 1000000 + 978307200000"
    for name, table, column, form in (("history.db", "visits", "visit_time", webkit), ("history.db", "urls", "last_visit_time", webkit), ("history.db", "downloads", "start_time", webkit), ("places.sqlite", "moz_historyvisits", "visit_date", micro), ("mmssms.db", "sms", "date", milli), ("contacts2.db", "calls", "date", milli), ("sms.db", "message", "date", apple)):
        out["times"][f"{name}/{table}/{column}"] = query(own[name].main, f"SELECT CAST(_rowid_ AS TEXT), {form.format(column)} FROM {table} ORDER BY _rowid_")
    out["julian"] = query(own["history.db"].main, "SELECT column1, strftime('%Y-%m-%dT%H:%M:%fZ', column1) FROM (VALUES (2461101.90413194), (2451544.5), (2461101.0), (2461101.50000001), (2464328.49999))")
    return out


def kanal_journal_before() -> bytes:
    """The same database without its last transaction: what the finished journal still shows."""
    return apps.messenger(THREADS, chat(50), page_size=1024, deletes=["UPDATE messages SET read_at = NULL WHERE id = 2"]).main


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for path in OUT.iterdir():
        path.unlink()
    result = {
        "tools": {
            "Python sqlite3": sqlite3.sqlite_version, "sqlite3 program (macOS)": tool("sqlite3", "--version").split()[0], "SQLite Dissect": importlib.metadata.version("sqlite_dissect"), "nska_deserialize": importlib.metadata.version("nska_deserialize"), "Python plistlib, tarfile, zlib": sys.version.split()[0],
            "plutil, Foundation, shasum": f"macOS {tool('sw_vers', '-productVersion').strip()} ({tool('sw_vers', '-buildVersion').strip()})", "bsdtar": tool("bsdtar", "--version").split(" - ")[0].strip(),
        },
        **databases(), **property_lists(), "android": android(), "ios": ios(),
    }
    # One line per top-level key keeps the file small and a later difference readable.
    lines = [f"{json.dumps(key)}: {json.dumps(value, ensure_ascii=False, separators=(',', ':'))}" for key, value in result.items()]
    (OUT / "golden.json").write_text("{\n" + ",\n".join(lines) + "\n}\n")
    sizes = {path.name: path.stat().st_size for path in sorted(OUT.iterdir())}
    print(json.dumps(result["tools"], indent=1), json.dumps(sizes, indent=1), sum(sizes.values()))


if __name__ == "__main__":
    main()
