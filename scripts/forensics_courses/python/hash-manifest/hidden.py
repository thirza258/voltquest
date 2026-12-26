import hashlib
import os
import tempfile
import zipfile

import harness
import work


def _container(entries):
    handle, name = tempfile.mkstemp(suffix=".zip")
    os.close(handle)
    with zipfile.ZipFile(name, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, content in entries:
            archive.writestr(path, content)
    return name


def test_folders():
    """Leaves out folder entries"""
    name = _container([("case/", b""), ("case/a.txt", b"a"), ("case/empty/", b"")])
    harness.equal([row["path"] for row in work.build_manifest(name)], ["case/a.txt"])


def test_empty_file():
    """Gives an empty file the SHA-256 of zero bytes"""
    row = work.build_manifest(_container([("empty.bin", b"")]))[0]
    harness.equal((row["size"], row["sha256"]), (0, hashlib.sha256(b"").hexdigest()))


def test_large_file():
    """Hashes a file that is larger than one read"""
    content = bytes(range(256)) * 1024
    row = work.build_manifest(_container([("large.bin", content)]))[0]
    harness.equal((row["size"], row["sha256"]), (len(content), hashlib.sha256(content).hexdigest()))


def test_removed():
    """Reports removed files, and only changed content as changed"""
    old = [{"path": "a", "size": 1, "sha256": "1"}, {"path": "b", "size": 1, "sha256": "2"}, {"path": "c", "size": 1, "sha256": "3"}]
    new = [{"path": "b", "size": 1, "sha256": "2"}, {"path": "c", "size": 9, "sha256": "4"}]
    harness.equal(work.compare(old, new), {"added": [], "removed": ["a"], "changed": ["c"]})


def test_damaged():
    """Raises an error for a damaged member instead of reporting a hash"""
    name = _container([("a.txt", b"evidence " * 50)])
    data = bytearray(open(name, "rb").read())
    data[45] ^= 0xFF
    with open(name, "wb") as handle:
        handle.write(data)
    harness.raises(Exception, lambda: work.build_manifest(name), "a damaged member")
