import os

import harness
import work


def test_rows():
    """Lists all twelve files of the file room, sorted by path"""
    manifest = work.build_manifest(harness.path("file-room.zip"))
    harness.equal(len(manifest), 12, "number of files")
    harness.equal(manifest[0]["path"], "FileRoom/Artwork/holiday.jpg", "first path")
    harness.equal([row["path"] for row in manifest], sorted(row["path"] for row in manifest), "order of the paths")


def test_values():
    """Records size and SHA-256 of poster-final.png"""
    rows = {row["path"]: row for row in work.build_manifest(harness.path("file-room.zip"))}
    poster = rows["FileRoom/Artwork/poster-final.png"]
    harness.equal(poster["size"], 638, "size")
    harness.equal(poster["sha256"], "37e20a6ea6d851c2b74d47188bddc33b8960308222ed119f6a9b9e11966810fe", "SHA-256")


def test_compare():
    """Compares the backup with the file room: two files added, two changed, none removed"""
    backup, current = (work.build_manifest(harness.path(name)) for name in ("backup.zip", "file-room.zip"))
    harness.equal(work.compare(backup, current), {
        "added": ["FileRoom/Artwork/holiday.jpg", "FileRoom/Orders/order-1184.txt"],
        "removed": [],
        "changed": ["FileRoom/Artwork/poster-final.png", "FileRoom/Orders/order-1182.txt"],
    }, "comparison")


def test_no_side_effects():
    """Leaves nothing behind in the evidence folder"""
    before = sorted(os.listdir(harness.EVIDENCE))
    work.build_manifest(harness.path("file-room.zip"))
    harness.equal(sorted(os.listdir(harness.EVIDENCE)), before, "files in the evidence folder")
