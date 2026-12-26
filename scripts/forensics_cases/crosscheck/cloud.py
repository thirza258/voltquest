"""Writes container image samples and records the final filesystem that ``crane export`` computes from their layers.

crane is the image tool of google/go-containerregistry; it applies whiteouts. dissect.target opens the same files as a
second reader, but version 3.25.1 lists whiteout markers instead of applying them, so it only confirms file contents.

Run in a scratch environment that has dissect.target, with the crane binary as argument:
    <venv>/bin/python scripts/forensics_cases/crosscheck/cloud.py /path/to/crane
"""

from __future__ import annotations

import hashlib
import importlib.metadata
import io
import json
import subprocess
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
from dissect.target import Target  # noqa: E402

from forensics_cases.lib import cloud  # noqa: E402
from forensics_cases.lib.clock import at, later  # noqa: E402

OUT = ROOT / "golden" / "cloud"


def sample(compress: bool) -> bytes:
    """Deleted file, replaced file, opaque directory, symlink and a long path (pax header)."""
    t = at("2026-04-01 08:00:00")
    deep = "opt/tools/" + "/".join(["component-with-a-long-name"] * 5) + "/readme.txt"
    base = cloud.layer({"etc/os-release": "NAME=Teaching\nID=teaching\n", "etc/passwd": "root:x:0:0:root:/root:/bin/sh\n", "var/cache/apk/index": "old", "var/cache/apk/list": "old", "usr/bin/tool": b"\x7fELF" + bytes(60), deep: "deep\n", "tmp": None}, time=t, links={"bin": "usr/bin"}, modes={"usr/bin/tool": 0o755})
    app = cloud.layer({"app/server.py": "print('v1')\n", "app/.env": "API_TOKEN=example-token-not-real\n", "app/keep.txt": "keep\n"}, time=later(t, minutes=1), owner=(1000, 1000, "app"))
    clean = cloud.layer({"app/server.py": "print('v2')\n", "var/cache/apk/new": "new"}, time=later(t, minutes=2), removed=["app/.env"], opaque=["var/cache/apk"])
    return cloud.image("shop/api:1.4.2", [(t, "/bin/sh -c #(nop) ADD file:rootfs.tar in / ", base), (later(t, minutes=1), "COPY . /app # buildkit", app), (later(t, minutes=1), "ENV MODE=production", None), (later(t, minutes=2), "RUN /bin/sh -c rm /app/.env # buildkit", clean)],
                       config={"Env": ["PATH=/usr/bin:/bin", "MODE=production"], "Entrypoint": ["python"], "Cmd": ["/app/server.py"], "User": "app", "WorkingDir": "/app", "Labels": {"team": "shop"}}, compress=compress)


def listing(path: Path) -> dict[str, str]:
    """Regular files of the merged filesystem with their SHA-256, as dissect.target presents them."""
    target = Target.open(path)
    out = {}
    for item in target.fs.path("/").rglob("*"):
        if not item.is_symlink() and item.is_file() and not str(item).startswith("/$fs$"):
            out[str(item)] = hashlib.sha256(item.read_bytes()).hexdigest()
    return dict(sorted(out.items()))


def exported(crane: str, path: Path) -> dict[str, dict]:
    data = subprocess.run([crane, "export", "-", "-"], input=path.read_bytes(), capture_output=True, check=True).stdout
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        return {f"/{m.name.rstrip('/')}": {"type": "directory" if m.isdir() else "symlink" if m.issym() else "file", "mode": m.mode, "uid": m.uid, "size": m.size, **({"link": m.linkname} if m.issym() else {}), **({"sha256": hashlib.sha256(archive.extractfile(m).read()).hexdigest()} if m.isfile() else {})}
                for m in sorted(archive.getmembers(), key=lambda m: m.name)}


def main() -> None:
    crane = sys.argv[1]
    OUT.mkdir(parents=True, exist_ok=True)
    version = subprocess.run([crane, "version"], capture_output=True, text=True, check=True).stdout.strip()
    golden = {"tools": {"crane": version, "dissect.target": importlib.metadata.version("dissect.target")}, "samples": {}}
    for name, compress in {"image.tar": False, "image-gz.tar": True}.items():
        (OUT / name).write_bytes(sample(compress))
        merged, seen = exported(crane, OUT / name), listing(OUT / name)
        for path, item in merged.items():
            assert item["type"] != "file" or seen[path] == item["sha256"], path
        golden["samples"][name] = merged
    (OUT / "golden.json").write_text(json.dumps(golden, indent=1) + "\n")
    print(golden["tools"], {name: len(files) for name, files in golden["samples"].items()})


if __name__ == "__main__":
    main()
