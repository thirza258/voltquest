"""Hash manifest of a ZIP evidence container. The evidence files are in /evidence and must not be changed."""

import hashlib
import zipfile


def build_manifest(container):
    """Return a list of {"path", "size", "sha256"} for every file in the container, sorted by path.

    `container` is a file path. Folders are left out. Do not unpack anything to disk.
    """
    manifest = []
    with zipfile.ZipFile(container) as archive:
        for info in archive.infolist():
            # TODO: skip folders, read the member in blocks and calculate its SHA-256.
            manifest.append({"path": info.filename, "size": 0, "sha256": ""})
    return manifest


def compare(before, after):
    """Compare two manifests. Return {"added": [...], "removed": [...], "changed": [...]} with sorted paths."""
    # TODO
    return {"added": [], "removed": [], "changed": []}


if __name__ == "__main__":
    for row in build_manifest("/evidence/file-room.zip"):
        print(row["sha256"][:16], row["size"], row["path"])
