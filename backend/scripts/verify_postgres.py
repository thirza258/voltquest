"""PostgreSQL checks the SQLite test suite cannot make (run by `make check-postgres`).

Usage: python scripts/verify_postgres.py postgresql+psycopg://user:password@host:port
The server must allow the user to create databases; vq_legacy, vq_restore and vq_old are recreated.
Checks: legacy create_all adoption with three concurrent `migrate upgrade` processes (schema equals the
models), exact shared rate-limit counts under 40 concurrent hits, a backup round trip between databases,
an older-revision backup restored into an empty current database, a PostgreSQL backup restored
into SQLite, and the global search queries (PostgreSQL LIKE is case-sensitive; SQLite's is not).
"""
import os, subprocess, sys, tempfile, threading, time
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else sys.exit(__doc__)
os.environ["DATABASE_URL"] = f"{BASE}/postgres"
os.environ.setdefault("JWT_SECRET", "x" * 40)
WORK = Path(tempfile.mkdtemp(prefix="vq-postgres-check-"))

from sqlalchemy import create_engine, text
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext

for _ in range(60):
    try:
        create_engine(f"{BASE}/postgres").connect().close(); break
    except Exception:
        time.sleep(1)

admin = create_engine(f"{BASE}/postgres", isolation_level="AUTOCOMMIT")
with admin.connect() as c:
    for name in ("vq_legacy", "vq_restore", "vq_old"):
        c.execute(text(f"DROP DATABASE IF EXISTS {name}")); c.execute(text(f"CREATE DATABASE {name}"))

from app.db import migrate, backup, models
from app.db.base import Base

def diffs(engine):
    with engine.connect() as c:
        return compare_metadata(MigrationContext.configure(c, opts={"compare_type": True}), Base.metadata)

# 1. Legacy adoption + two workers starting together.
legacy = create_engine(f"{BASE}/vq_legacy")
migrate.upgrade(legacy, "0001_baseline")
with legacy.begin() as c:
    c.execute(text("DROP TABLE alembic_version"))
    c.execute(text("INSERT INTO players (id, display_name, xp, settings, created_at) VALUES ('legacy-1','Legacy',120,'{}',now())"))
env = {**os.environ, "DATABASE_URL": f"{BASE}/vq_legacy"}
procs = [subprocess.Popen([sys.executable, "-m", "app.db.migrate", "upgrade"], cwd=BACKEND, env=env,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for _ in range(3)]
outs = [p.communicate()[0].decode() for p in procs]
assert all(p.returncode == 0 for p in procs), outs
with legacy.connect() as c:
    assert migrate.current_revision(c) == migrate.head_revision()
    assert c.execute(text("SELECT xp, token_version FROM players WHERE id='legacy-1'")).one() == (120, 0)
assert diffs(legacy) == [], diffs(legacy)
print("1 legacy adoption + 3 concurrent upgrades: ok, schema equals models")

# 2. Shared rate limit counting under concurrency (IntegrityError retry path).
from sqlalchemy.orm import sessionmaker
from app.services import rate_limits
Session = sessionmaker(bind=legacy)
def hit():
    with Session() as db:
        rate_limits.count_hit(db, "pg-check", 600)
threads = [threading.Thread(target=hit) for _ in range(40)]
[t.start() for t in threads]; [t.join() for t in threads]
with legacy.connect() as c:
    total = c.execute(text("SELECT sum(count) FROM rate_limit_buckets WHERE key='pg-check'")).scalar()
assert total == 40, total
print("2 40 concurrent rate-limit hits counted exactly:", total)

# 3. Backup round trip between databases, with binary, JSON and timestamps.
from app.db.models import Player, CourseCertificate, CourseProgress, AuditEvent, PathEnrollment
from datetime import datetime, timezone
with Session() as db:
    db.add(CourseCertificate(id="2b0f7f0e-4b39-4c4f-9f0e-000000000009", player_id="legacy-1", course_id="c1", course_version=1,
        course_title="C", course_path="/courses/c1", learner_name="L", percent=100,
        issued_at=datetime(2026, 12, 1, 8, 30, tzinfo=timezone.utc), verification_url="https://x/c", pdf=b"%PDF\x00\xff", pdf_sha256="0"*64))
    db.add(CourseProgress(player_id="legacy-1", course_id="c1", course_version=1, read_lessons=["a", "b"], attempts=2,
        best_percent=100, last_percent=80, imported_attempts=0, updated_at=datetime.now(timezone.utc)))
    db.add(AuditEvent(actor_id="legacy-1", action="auth.login", target_type="player", target_id="legacy-1", detail={"k": 1}))
    db.add(PathEnrollment(player_id="legacy-1", path_id="network-engineer", path_version=1, enrolled_at=datetime.now(timezone.utc)))
    db.commit()
out = WORK / "pg.json.gz"
counts = backup.export(legacy, out)
restored = create_engine(f"{BASE}/vq_restore")
assert backup.restore(restored, out) == counts, counts
def snapshot(engine):
    with engine.connect() as c:
        return {t.name: [dict(r) for r in c.execute(t.select().order_by(*t.primary_key.columns)).mappings()] for t in backup._reflect(c)}
assert snapshot(legacy) == snapshot(restored)
print("3 PostgreSQL backup round trip: identical rows", counts)

# 4. Older-revision backup into an empty current database; SQLite to PostgreSQL move.
old = create_engine(f"{BASE}/vq_old")
migrate.upgrade(old, "0002_security_foundation")
with old.begin() as c:
    c.execute(text("INSERT INTO players (id, display_name, xp, settings, created_at, token_version) VALUES ('old-1','Old',5,'{}',now(),2)"))
old_file = out.with_name("old.json.gz")
backup.export(old, old_file)
with admin.connect() as c:
    c.execute(text("DROP DATABASE vq_old WITH (FORCE)")); c.execute(text("CREATE DATABASE vq_old"))
old = create_engine(f"{BASE}/vq_old")
migrate.upgrade(old)  # empty, at head
backup.restore(old, old_file)
with old.connect() as c:
    assert migrate.current_revision(c) == migrate.head_revision()
    assert c.execute(text("SELECT token_version FROM players WHERE id='old-1'")).scalar() == 2
print("4 0002 backup restored into an empty head database (downgrade, load, upgrade): ok")

sqlite_path = out.with_name("move.db")
sqlite_path.unlink(missing_ok=True)
lite = create_engine(f"sqlite:///{sqlite_path}")
assert backup.restore(lite, out) == counts
with lite.connect() as c:
    assert c.execute(text("SELECT pdf FROM course_certificates")).scalar() == b"%PDF\x00\xff"
print("5 PostgreSQL backup restored into SQLite: ok")

# 6. Global search SQL: case-folded LIKE with escapes, visibility rules and category facets.
from datetime import timedelta
from sqlalchemy import select
from app.db.models import Project, DiscussionThread
from app.domain.search import like_pattern
from app.services import community, search
now = datetime.now(timezone.utc)
with Session() as db:
    db.add_all([
        Project(owner_id="legacy-1", name="Greenhouse C++ node", description="Soil at 100% humidity", board="esp32",
                board_mode="half", circuit={}, code="", is_public=True, share_slug="pg-greenhouse", created_at=now - timedelta(days=1)),
        Project(owner_id="legacy-1", name="Greenhouse private", description="draft", board="uno", board_mode="half",
                circuit={}, code="", is_public=False, share_slug=None, created_at=now),
        DiscussionThread(author_id="legacy-1", category="help", title="GREENHOUSE fan_speed resets", body="relay",
                         last_activity_at=now - timedelta(hours=1)),
        DiscussionThread(author_id="legacy-1", category="builds", title="Withdrawn", body="greenhouse hidden body",
                         is_deleted=True, reply_count=2, last_activity_at=now),
    ])
    db.commit()
    found = search.search(q="greenhouse c++", types=["project", "thread"], difficulty="", category="", sort="relevance",
                          limit=10, offset=0, db=db)
    assert [(r.type, r.id) for r in found.results] == [("project", "pg-greenhouse")], found.results
    found = search.search(q="Greenhouse", types=["thread"], difficulty="", category="", sort="recent", limit=10, offset=0, db=db)
    assert [r.title for r in found.results] == ["GREENHOUSE fan_speed resets"], found.results
    assert {f.id: f.count for f in found.facets.categories} == {"help": 1}, found.facets
    literal = lambda q: db.scalars(select(DiscussionThread.title).where(community.thread_text_matches(like_pattern(q)))).all()
    assert literal("fan_speed") == ["GREENHOUSE fan_speed resets"] and literal("fan%speed") == [] and literal("n_s") == ["GREENHOUSE fan_speed resets"]
    assert literal("fanxspeed") == []  # "_" is literal, not "any character"
print("6 search SQL (lowered LIKE, escapes, visibility, facets): ok")
print("All PostgreSQL checks passed.")
