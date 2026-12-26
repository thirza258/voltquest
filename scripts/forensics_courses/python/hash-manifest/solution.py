"""Hash manifest of a ZIP evidence container. The evidence files are in /evidence and must not be changed."""

import hashlib
import zipfile

BLOCK = 65536


def build_manifest(container):
    """Return a list of {"path", "size", "sha256"} for every file in the container, sorted by path.

    `container` is a file path. Folders are left out. Nothing is unpacked to disk.
    """
    manifest = []
    with zipfile.ZipFile(container) as archive:
        for info in archive.infolist():
            if info.is_dir():
                continue
            digest, size = hashlib.sha256(), 0
            with archive.open(info) as member:
                while block := member.read(BLOCK):
                    digest.update(block)
                    size += len(block)  # count what was read; the size in the directory is only a claim
            manifest.append({"path": info.filename, "size": size, "sha256": digest.hexdigest()})
    return sorted(manifest, key=lambda row: row["path"])


def compare(before, after):
    """Compare two manifests. Return {"added": [...], "removed": [...], "changed": [...]} with sorted paths."""
    old = {row["path"]: row["sha256"] for row in before}
    new = {row["path"]: row["sha256"] for row in after}
    return {
        "added": sorted(new.keys() - old.keys()),
        "removed": sorted(old.keys() - new.keys()),
        "changed": sorted(path for path in old.keys() & new.keys() if old[path] != new[path]),
    }


if __name__ == "__main__":
    for row in build_manifest("/evidence/file-room.zip"):
        print(row["sha256"][:16], row["size"], row["path"])
