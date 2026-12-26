"""Writes disk images with lib/disk.py and records how other programs read them.

Run in a scratch environment that has pytsk3, libfsntfs, libfsext, libfsfat, dissect.ntfs, dissect.fat, dissect.extfs,
dissect.volume, pyewf, pyvmdk and pyvhdi (no project dependencies):
    <venv>/bin/python scripts/forensics_cases/crosscheck/disk.py [--e2fsprogs DIR] [--ntfsprogs DIR] [--renew --populate FILE]

`own-*` images come from lib/disk.py and are written on every run. `foreign-*` images were made by mke2fs and debugfs, by mkntfs
and libntfs-3g (program: golden/disk/foreign-ntfs.c), and by macOS (hdiutil). They test the JavaScript reader on volumes this project did not
write, and are kept unless --renew asks for new ones. DIR is a build directory; without it the file system checks of those
programs are skipped, and the output says so.

`wrapped-*` samples are some of the same disks inside E01, VMDK and VHDX files (lib/images.py). The operations of the disk
viewer have to give the same results on them as on the raw image.

golden.json holds the entries as Sleuth Kit lists them. The other readers must agree with it, or the run fails; `KNOWN` names every
point where a program reads something differently on purpose or by mistake, with the reason found in its source.
"""

from __future__ import annotations

import argparse
import calendar
import gzip
import hashlib
import importlib.metadata
import io
import json
import os
import platform
import shutil
import sqlite3
import struct
import subprocess
import sys
import tempfile
import time
import zipfile
import zlib
from pathlib import Path

os.environ["TZ"] = "UTC"  # Sleuth Kit turns the local times of FAT into the zone of the computer
time.tzset()
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import pyewf  # noqa: E402
import pyfsext  # noqa: E402
import pyfsfat  # noqa: E402
import pyfsntfs  # noqa: E402
import pytsk3 as tsk  # noqa: E402
import pyvhdi  # noqa: E402
import pyvmdk  # noqa: E402
from dissect.extfs import ExtFS  # noqa: E402
from dissect.fat import FATFS  # noqa: E402
from dissect.ntfs import NTFS  # noqa: E402
from dissect.volume.disk import Disk  # noqa: E402

from forensics_cases.lib import images as wrappers  # noqa: E402
from forensics_cases.lib.clock import WIB, at  # noqa: E402
from forensics_cases.lib.disk import File, Image, Part, ext4, fat, gpt, mbr, ntfs, zone_identifier  # noqa: E402

OUT = ROOT / "golden" / "disk"
TYPES = {1: "NTFS", 2: "FAT12", 4: "FAT16", 8: "FAT32", 128: "EXT2", 256: "EXT3", 8192: "EXT4"}      # TSK_FS_TYPE_ENUM
KNOWN = {
    "short link": "Sleuth Kit returns zeros for the content of a symbolic link that is stored inside the inode; its target is in the metadata",
    "bad clusters": "Sleuth Kit reads $BadClus:$Bad as empty; the stream is sparse and as long as the volume",
    "reused inode": "Sleuth Kit shows a removed ext name with the metadata of the file that has the inode now",
    "reused record": "Sleuth Kit shows a name from the slack of an NTFS index with the metadata of the file that has the MFT record now",
    "reserved record": "MFT records 12 to 23 are reserved. Sleuth Kit lists them as orphans; they never held a file",
    "reused cluster": "Sleuth Kit stops reading a deleted FAT file when its first cluster is in use",
    "no reference": "An index entry in slack whose start was overwritten. Sleuth Kit lists it with address 0",
    "extra inode part": "Sleuth Kit reads creation times and nanoseconds on ext4 only, although ext2 and ext3 volumes with large inodes have them. The times of these volumes come from libfsext",
    "long link": "Sleuth Kit gives the target of a symbolic link that has its own block as content only",
    "short name": "Sleuth Kit replaces characters outside ASCII in 8.3 names",
    "month": "libfsfat 20260826 adds the days of the current month to every date, so 2 March becomes 2 April. macOS wrote 2 March into foreign-macos-gpt",
    "last sector": "dissect.volume leaves out the last sector of a GPT partition: it subtracts the first from the last LBA, which is inclusive",
}


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# -- Content -----------------------------------------------------------------------------------------------------------

def png(width: int = 12, height: int = 8) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\0" + bytes((x * 20 + y * channel * 9) % 256 for x in range(width) for channel in range(3)) for y in range(height))
    stored = b"\x78\x01\x01" + struct.pack("<HH", len(rows), len(rows) ^ 0xFFFF) + rows + struct.pack(">I", zlib.adler32(rows))     # not compressed, so every zlib gives the same bytes
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", stored) + chunk(b"IEND", b"")


def pdf(line: str) -> bytes:
    stream = f"BT /F1 12 Tf 40 100 Td ({line}) Tj ET".encode()
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>", b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>", b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream)]
    out, places = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        places.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    table = b"xref\n0 5\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % place for place in places)
    return out + table + b"trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % len(out)


def archive(members: dict[str, bytes]) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as target:
        for name, data in members.items():
            target.writestr(zipfile.ZipInfo(name, (2019, 2, 20, 9, 0, 0)), data)
    return out.getvalue()


def database() -> bytes:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "notes.db"
        connection = sqlite3.connect(path)
        connection.executescript("PRAGMA page_size=1024; CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT);")
        connection.executemany("INSERT INTO notes (body) VALUES (?)", [(f"note {i}",) for i in range(40)])
        connection.commit()
        connection.close()
        data = bytearray(path.read_bytes())
    data[96:100] = struct.pack(">I", 3045001)       # the version of the library that wrote it, which differs between computers
    return bytes(data)


def gz(name: str, data: bytes) -> bytes:
    """A gzip file with one stored block, so that it does not depend on the compressor."""
    return b"\x1f\x8b\x08\x08" + struct.pack("<I", 1550653200) + b"\0\x03" + name.encode() + b"\0" + b"\x01" + struct.pack("<HH", len(data), len(data) ^ 0xFFFF) + data + struct.pack("<II", zlib.crc32(data), len(data))


JPEG, GIF, PNG = (OUT / "sips.jpg").read_bytes(), (OUT / "sips.gif").read_bytes(), png()
PDF, ZIP, SQLITE = pdf("Transport list"), archive({"list.csv": b"item;value\n" * 60, "notes/readme.txt": b"second member"}), database()
DOCX = archive({"[Content_Types].xml": b"<Types/>", "word/document.xml": b"<w:document/>"})
GZIP = gz("backup.log", b"line of a log\n" * 80)


# -- Images ------------------------------------------------------------------------------------------------------------
# Dates are in 2019 on purpose: Sleuth Kit accepts names from the slack of an NTFS index only when their times lie before 2020.

def own_ntfs() -> Image:
    day = lambda text: at(f"2019-{text}", WIB)  # noqa: E731
    real = day("02-20 04:05:06.789012")
    files = [
        File("/Users/ana/Documents/notes.txt", b"resident content\r\n", created=day("02-01 09:00:00.1234"), modified=day("02-03 10:11:12.654321"), accessed=day("02-04 08:00:00"), attributes="ra", owner="S-1-5-21-1004336348-1177238915-682003330-1001"),
        File("/Users/ana/Documents/report.docx", DOCX * 12, runs=(1,), slack=b"earlier draft: budget 48,000", created=day("02-02 09:00:00"), owner="S-1-5-21-1004336348-1177238915-682003330-1001"),
        File("/Users/ana/Downloads/setup.exe", b"MZ" + bytes(range(200)) * 30, streams={"Zone.Identifier": zone_identifier("https://files.example/setup.exe", "https://files.example/")}, created=day("02-05 11:00:00")),
        File("/Windows/Temp/svc.dll", b"MZ" + b"\x90" * 1500, resident=False, created=at("2009-07-14 01:14:24"), changed=day("02-20 04:07:00.5"), names=dict.fromkeys(("created", "modified", "changed", "accessed"), real)),
        File("/Users/ana/hidden.txt", b"visible part", streams={"payload": b"PAYLOAD " * 700, "note": b"short"}, attributes="hs", created=day("02-06 09:00:00")),
        File("/Users/ana/plan.txt", b"secret plan\n" * 500, created=day("02-07 09:00:00"), deleted=day("02-21 09:00:00")),
        File("/Users/ana/photo.jpg", JPEG + b"\xEE" * 11000, created=day("02-08 09:00:00"), deleted=day("02-21 09:01:00")),
        File("/Users/ana/new.bin", b"N" * 5000, over="/Users/ana/photo.jpg", over_at=1, created=day("02-22 09:00:00")),
        File("/Users/ana/gone.xls", b"G" * 6000, created=day("02-09 09:00:00"), deleted=day("02-21 09:02:00")),
        File("/Users/ana/replacement.xls", b"R" * 6000, over="/Users/ana/gone.xls", created=day("02-23 09:00:00")),
        File("/Old/Projects", dir=True, created=day("02-10 08:00:00"), deleted=day("02-21 09:03:30")), File("/Old/Projects/letter.txt", b"in a deleted folder " * 300, created=day("02-10 09:00:00"), deleted=day("02-21 09:03:00")),
        File("/Scratch", dir=True, created=day("02-10 10:00:00"), deleted=day("02-21 09:03:50")), File("/Scratch/stranded.txt", b"its folder is gone " * 100, created=day("02-10 10:05:00"), deleted=day("02-21 09:03:40")), File("/Tools", dir=True, created=day("02-23 11:00:00"), reuse="/Scratch"),
        *[File(f"/Many/picture {number:03d} of the harbour.jpg", b"%d" % number * 30, created=day("02-11 08:00:00")) for number in range(45)],
        File("/Many/zz removed first.txt", b"record reused", created=day("02-12 08:00:00"), deleted=day("02-21 09:04:00")), File("/Many/zz removed second.txt", b"record kept", created=day("02-12 08:00:00"), deleted=day("02-21 09:05:00")),
        File("/latest.txt", b"took the record of a deleted file", reuse="/Many/zz removed first.txt", created=day("02-24 08:00:00")),
        File("/", streams={"backup.zip": ZIP, "note": b"stream of the root directory"}, accessed=day("02-25 08:00:00")), File("/Shared", dir=True, streams={"list": b"stream of a directory " * 30, "note": b"short"}, created=day("02-24 09:00:00")),
    ]
    usn = [dict(path="/Users/ana/plan.txt", reason="FILE_CREATE", time=day("02-07 09:00:00")), dict(path="/Users/ana/plan.txt", reason="DATA_EXTEND|FILE_CREATE|CLOSE", time=day("02-07 09:00:01")), dict(path="/Windows/Temp/svc.dll", reason="BASIC_INFO_CHANGE|CLOSE", time=day("02-20 04:07:00.5")),
           dict(path="/Users/ana/new.bin", reason="RENAME_OLD_NAME", time=day("02-22 09:10:00"), name="download.part"), dict(path="/Users/ana/new.bin", reason="RENAME_NEW_NAME|CLOSE", time=day("02-22 09:10:00")), dict(path="/Users/ana/plan.txt", reason="FILE_DELETE|CLOSE", time=day("02-21 09:00:00")),
           dict(path="wiper.exe", reason="FILE_DELETE|CLOSE", time=day("02-23 10:00:00"), entry=(200, 4), parent=(66, 1))]
    return ntfs(files, size=2 << 20, created=day("01-05 08:00:00"), label="Büro", usn=usn, usn_start=8192, stray=[PNG, PDF, ZIP, b"\0" * 100 + GIF, SQLITE, GZIP])


def fat_files(slack: bytes) -> list[File]:
    day = lambda text: at(f"2019-{text}", WIB)  # noqa: E731
    return [
        File("/README.TXT", b"Plain 8.3 name\r\n", created=day("02-01 09:00:01.250"), modified=day("02-01 09:00:02")), File("/readme.md", b"lower case\n", created=day("02-01 09:01:03.990"), modified=day("02-03 10:11:12"), attributes="rh"),
        File("/Reports/Quarterly report 2019 final.docx", b"REPORT " * 900, created=day("02-02 09:00:00"), modified=day("02-04 17:30:44"), accessed=day("02-20 08:00:00"), slack=slack),
        File("/Reports/plan.doc", b"PLAN " * 1500, created=day("02-05 11:00:00"), deleted=True), File("/Reports/Budget draft with a long name.xlsx", b"BUDGET " * 1200, created=day("02-06 11:00:00"), deleted=True),
        File("/Reports/new notes.txt", b"n" * 1700, created=day("02-21 08:00:00"), over="/Reports/Budget draft with a long name.xlsx", over_at=2),
        File("/photo.jpg", JPEG + b"P" * 4000, created=day("02-07 11:00:00"), deleted=True), File("/taken.bin", b"T" * 6000, created=day("02-22 11:00:00"), over="/photo.jpg"),
        File("/fragments.bin", bytes(range(256)) * 40, created=day("02-08 11:00:00"), runs=(1, 2)), File("/scattered.bin", bytes(range(255)) * 20, created=day("02-08 11:02:00"), runs=(2,), deleted=True), File("/empty.txt", b"", created=day("02-08 11:01:00")), File("/empty and gone.txt", b"", created=day("02-08 11:01:00"), deleted=True),
        File("/Old stuff", dir=True, created=day("02-09 11:00:00"), deleted=True), File("/Old stuff/inside one.txt", b"inside " * 500, created=day("02-09 11:05:00"), deleted=True),
        File("/Archive", dir=True, created=day("02-10 11:00:00"), deleted=True), File("/Archive/orphaned letter.txt", b"letter " * 300, created=day("02-10 11:05:00"), deleted=True), File("/Archiv2", dir=True, created=day("02-23 11:00:00"), reuse="/Archive"),
        File("/A very long file name that was here before.txt", b"gone " * 100, created=day("02-11 11:00:00"), deleted=True), File("/short new.txt", b"short", created=day("02-23 12:00:00"), reuse="/A very long file name that was here before.txt"),
        File("/Größe.txt", "Größe\n".encode(), created=day("02-12 11:00:00")), *[File(f"/Many/picture {number:03d}.jpg", b"\xFF\xD8\xFF" + bytes([number]) * 300, created=day("02-13 11:00:00")) for number in range(30)],
    ]


def own_fat12(*later: bytes) -> Image:
    return fat(fat_files(b"old bytes in the slack"), size=1 << 20, cluster=1024, bits=12, created=at("2019-01-05 08:00:00", WIB), tz=WIB, label="USB STICK", stray=[PNG, PDF, *later])


def own_fat16() -> Image:
    return fat(fat_files(b""), size=4 << 20, cluster=512, bits=16, created=at("2019-01-05 08:00:00", WIB), tz=WIB, stray=[ZIP])


def own_ext4(**options) -> Image:
    day = lambda text: at(f"2026-{text}")  # noqa: E731
    ana = dict(uid=1000, gid=1000)
    files = [
        File("/home/ana", dir=True, created=day("01-05 08:11:00"), mode=0o750, **ana), File("/home/ana/notes.txt", b"notes\n" * 40, created=day("02-01 09:00:01.123456"), modified=day("02-01 09:05:02.654321"), accessed=day("02-10 07:00:00.5"), mode=0o640, **ana),
        File("/home/ana/plan.txt", b"PLAN " * 900, created=day("02-02 09:00:00"), modified=day("02-02 09:30:00.25"), deleted=day("02-20 10:00:00.75"), **ana), File("/home/ana/photo.jpg", JPEG + b"\xEE" * 8000, created=day("02-03 09:00:00"), deleted=day("02-20 10:05:00"), **ana),
        File("/home/ana/link", link="notes.txt", created=day("02-03 10:00:00"), **ana), File("/home/ana/long link", link="/srv/a/path/that/is/longer/than/sixty/characters/so/it/needs/a/block/of/its/own.txt", created=day("02-03 10:01:00")),
        File("/home/ana/fragments.bin", bytes(range(256)) * 40, created=day("02-04 11:00:00"), runs=(1, 2), uid=70000, gid=70001), File("/home/ana/.bash_history", b"ls -la\nrm plan.txt\n", created=day("02-05 11:00:00"), modified=day("02-20 10:06:00"), mode=0o600, **ana),
        File("/tmp", dir=True, created=day("01-05 08:12:00"), mode=0o1777), File("/tmp/work/inside.txt", b"inside " * 300, created=day("02-06 08:01:00"), deleted=day("02-21 07:59:59")),
        File("/tmp/over.bin", b"O" * 3000, created=day("02-22 08:00:00"), over="/home/ana/plan.txt"), File("/tmp/again.txt", b"inode reused\n", created=day("02-23 08:00:00"), reuse="/home/ana/photo.jpg"),
        File("/", accessed=day("02-25 08:00:00.125"), changed=day("02-24 08:00:01"), mode=0o711, gid=50), File("/empty", b"", created=day("02-24 08:00:00")), *[File(f"/var/log/file-{number:03d}.log", b"line %d\n" % number, created=day("02-13 11:00:00")) for number in range(30)],
    ]
    return ext4(files, created=day("01-05 08:00:00"), label="EVIDENCE", **options)


def own_volumes() -> tuple[Image, Image, Image]:
    created = at("2026-01-05 08:00:00")
    return (ntfs([File("/a.txt", b"on NTFS", created=created), File("/removed.txt", b"was here " * 200, created=created, deleted=at("2026-02-01 08:00:00"))], size=640 << 10, created=created, label="DATA"),
            fat([File("/a.txt", b"on FAT", created=created)], size=256 << 10, cluster=512, created=created, tz=WIB, label="SMALL"), ext4([File("/a.txt", b"on ext4", created=created)], size=256 << 10, inodes=32, created=created, label="root"))


def own_gpt() -> Image:
    data, small, linux = own_volumes()
    return gpt([Part(small, "efi", name="EFI system partition"), Part(data, name="Basic data partition", attributes=1 << 62), Part(linux, name="linux", before=small.data)], disk_size=5 << 20, align=512, tail=ZIP)


def own_mbr() -> Image:
    data, small, linux = own_volumes()
    return mbr([Part(data, active=True), Part(small, before=PNG), Part(linux, logical=True), Part(small, logical=True, size=300 << 10), Part(data, logical=True, before=b"note left in a gap")], disk_size=5 << 20, align=128, tail=PDF)


OWN = {"own-ntfs": own_ntfs, "own-fat12": own_fat12, "own-fat16": own_fat16, "own-ext4": lambda: own_ext4(size=2 << 20, journal=True, stray=[PDF, SQLITE]), "own-ext4-4k": lambda: own_ext4(size=1 << 20, block=4096), "own-gpt": own_gpt, "own-mbr": own_mbr}


def wrapped(disks: dict[str, bytes], work: Path, problems: list[str]) -> list[dict]:
    """The same disks as E01, VMDK and VHDX, and a snapshot delta, each read back with the library of its format."""
    after = own_fat12(ZIP).data        # the disk after the snapshot: free space holds one more old file
    files = {
        "wrapped-own-gpt.E01": ("own-gpt", disks["own-gpt"], wrappers.e01(disks["own-gpt"], case_number="VQ-2026-014", evidence_number="EV-001", description="Disk with three volumes", examiner="R. Wibisana", acquired=at("2026-03-02 09:00:00", WIB), tz=WIB, compression="best")),
        "wrapped-foreign-macos-gpt.vmdk": ("foreign-macos-gpt", disks["foreign-macos-gpt"], wrappers.vmdk_sparse(disks["foreign-macos-gpt"], name="wrapped-foreign-macos-gpt.vmdk")),
        "wrapped-own-fat12.vhdx": ("own-fat12", disks["own-fat12"], wrappers.vhdx(disks["own-fat12"])),
        "wrapped-own-fat12-delta.vmdk": ("own-fat12", after, wrappers.vmdk_delta(disks["own-fat12"], after, parent_name="wrapped-own-fat12.vmdk")),
    }
    (work / "wrapped-own-fat12.vmdk").write_bytes(wrappers.vmdk_sparse(disks["own-fat12"], name="wrapped-own-fat12.vmdk"))

    def open_vmdk(name: str):
        handle = pyvmdk.handle()
        handle.open(str(work / name))
        handle.open_extent_data_files()
        return handle

    out = []
    for name, (parent, media, data) in files.items():
        (work / name).write_bytes(data)
        if name.endswith(".E01"):
            library, handle = "libewf", pyewf.handle()
            handle.open([str(work / name)])
        elif name.endswith(".vhdx"):
            library, handle = "libvhdi", pyvhdi.file()
            handle.open(str(work / name))
        else:
            library, handle = "libvmdk", open_vmdk(name)
            if "delta" in name:
                handle.set_parent(open_vmdk("wrapped-own-fat12.vmdk"))
        if handle.read(handle.get_media_size()) != media:
            problems.append(f"{name}: {library} reads another disk than the one that was wrapped")
        (OUT / f"{name}.gz").write_bytes(gzip.compress(data, 9, mtime=0))
        out.append({"file": f"{name}.gz", "sha256": sha(data), "of": parent, "media": sha(media), "checks": {library: "decodes to the same disk"}})
    return out


def foreign(args, work: Path) -> dict[str, bytes]:
    """Volumes made by other programs. Their clocks are set, except the one of macOS."""
    def run(*command, **options):
        done = subprocess.run([str(part) for part in command], capture_output=True, text=True, **options)
        if done.returncode > options.get("allowed", 1):
            raise SystemExit(f"{command[0]} failed: {done.stderr or done.stdout}")
        return done
    out, clock = {}, {**os.environ, "E2FSPROGS_FAKE_TIME": "1767600000"}
    (work / "small").write_bytes(b"written by debugfs\n")
    (work / "big").write_bytes(b"".join(b"%08d\n" % number for number in range(36000)))
    (work / "mid").write_bytes(b"M" * 20000)
    (work / "sparse").write_bytes(b"S" * 5000 + bytes(200000) + b"E" * 100)
    script = "\n".join(["mkdir docs", "mkdir docs/2026", "mkdir many", f"write {work}/small docs/small.txt", f"write {work}/big docs/2026/big.txt", f"write {work}/mid docs/mid.bin", f"write {work}/sparse docs/sparse.bin", "symlink docs/short small.txt", "symlink docs/long /srv/a/path/that/is/longer/than/sixty/characters/so/it/needs/a/block/of/its/own.txt",
                        *[f"write {work}/small many/file-number-{number:03d}-with-a-long-name.txt" for number in range(90)], f"write {work}/mid docs/gone.bin", f"write {work}/small docs/gone-small.txt", "ln docs/small.txt docs/2026/second-name.txt", "set_inode_field docs/small.txt links_count 2", "set_inode_field docs/small.txt uid 1000", "set_inode_field docs/small.txt gid 70000",
                        "set_inode_field docs/small.txt mode 0100640", "set_inode_field docs/small.txt mtime 20260202024000", "set_inode_field docs/small.txt mtime_extra 0x1d6f3454", "cd docs", "mknod pipe p", "cd /"]) + "\n"
    remove = "rm docs/gone.bin\nrm docs/gone-small.txt\nrm many/file-number-050-with-a-long-name.txt\n"
    for name, kind, block, size in (("foreign-ext4", "ext4", 1024, "20M"), ("foreign-ext2", "ext2", 1024, "2M")):
        path = work / name
        run(args.e2fsprogs / "misc/mke2fs", "-F", "-q", "-t", kind, "-b", block, "-I", 256, "-L", "FOREIGN", "-U", "11111111-2222-3333-4444-555555555555", "-E", "hash_seed=11111111-2222-3333-4444-555555555556,root_owner=0:0", path, size, env=clock)
        run(args.e2fsprogs / "debugfs/debugfs", "-w", "-f", "/dev/stdin", path, input=script, env=clock)
        run(args.e2fsprogs / "e2fsck/e2fsck", "-fyD", path, env=clock)      # builds the hashed directory index
        run(args.e2fsprogs / "debugfs/debugfs", "-w", "-f", "/dev/stdin", path, input=remove, env=clock)
        out[name] = path.read_bytes()
    path = work / "foreign-ntfs"
    path.write_bytes(bytes(3 << 20))
    run(args.ntfsprogs / "mkntfs", "-F", "-Q", "-q", "-L", "FOREIGN", "-c", 4096, "-p", 0, "-H", 255, "-S", 63, "-s", 512, path)
    run(args.populate, path, 1550653200, "more")
    out["foreign-ntfs"] = path.read_bytes()
    folder = work / "source"
    (folder / "Letters").mkdir(parents=True)
    (folder / "Photos").mkdir()
    for name, data in (("Letters/Letter to the museum.txt", b"Dear museum,\nplease find the list attached.\n"), ("NOTE.TXT", b"short\n"), ("lower.txt", b"lower\n"), ("Photos/Harbour at sunrise.jpg", JPEG), ("Photos/Größenliste – Übersicht.txt", b"x"), ("empty.txt", b"")):
        (folder / name).write_bytes(data)
    for item in [folder, *folder.rglob("*")]:
        os.utime(item, (1772460309, 1772460309))
    for name, system, size, layout in (("foreign-macos-gpt", "MS-DOS", "3m", "GPTSPUD"), ("foreign-macos-fat32", "MS-DOS FAT32", "36m", "NONE")):
        run("hdiutil", "create", "-quiet", "-srcfolder", folder, "-fs", system, "-volname", "HARBOUR", "-size", size, "-layout", layout, "-format", "UDTO", work / name)       # it detaches the image itself
        out[name] = (work / f"{name}.cdr").read_bytes()
    return out


# -- Readers -----------------------------------------------------------------------------------------------------------

def nanoseconds(seconds: int, rest: int) -> str | None:
    return str(seconds * 10**9 + rest) if seconds or rest else None


def sleuthkit(path: Path, offset: int = 0) -> tuple[str, list[dict]]:
    """Every name with its metadata. A name whose metadata is not allocated any more is resolved by its address, as istat does.
    The root directory comes first, with the path "/". On FAT it has no metadata of its own, so it is left out there."""
    volume, rows, seen = tsk.FS_Info(tsk.Img_Info(str(path)), offset=offset), [], set()
    kind = TYPES[int(volume.info.ftype)]

    def measure(row: dict, file) -> dict:
        meta = file.info.meta
        row |= {"dir": meta.type in (tsk.TSK_FS_META_TYPE_DIR, tsk.TSK_FS_META_TYPE_VIRT_DIR), "size": meta.size, "allocated": bool(int(meta.flags) & int(tsk.TSK_FS_META_FLAG_ALLOC)), "sequence": meta.seq,
                "mode": int(meta.mode), "uid": meta.uid, "gid": meta.gid, "links": meta.nlink, "link": meta.link.decode() if meta.link else None, "times": [nanoseconds(meta.crtime, meta.crtime_nano), nanoseconds(meta.mtime, meta.mtime_nano), nanoseconds(meta.ctime, meta.ctime_nano), nanoseconds(meta.atime, meta.atime_nano)], "streams": []}
        for attribute in file:
            info = attribute.info
            if int(info.type) not in (1, 128):
                continue
            data = file.read_random(0, info.size, info.type, info.id) if info.size else b""
            if len(data) < info.size and kind.startswith("FAT") and row["deleted"]:
                row["skip"] = "reused cluster"
            row["streams"].append({"name": (info.name or b"").decode("utf-8", "replace"), "size": info.size, "sha256": sha(data), "runs": [[run.addr, run.len] for run in attribute if not int(run.flags) & 2 and (run.addr or not kind.startswith("EXT"))]})       # on ext, block 0 stands for a hole
        return row

    def visit(directory, prefix: str, depth: int):
        for item in directory:
            name = item.info.name
            text = name.name.decode("utf-8", "replace")
            if text in (".", "..") or text.endswith("(Volume Label Entry)"):
                continue
            deleted, live = bool(int(name.flags) & int(tsk.TSK_FS_NAME_FLAG_UNALLOC)), item.info.meta is not None
            row = {"path": f"{prefix}/{text}", "id": name.meta_addr, "deleted": deleted}
            if name.meta_addr == 0 and deleted and not live:
                rows.append({**row, "known": "no reference"})
                continue
            measure(row, item if live else volume.open_meta(inode=name.meta_addr))
            row["short"] = (name.shrt_name or b"").decode("utf-8", "replace")
            rows.append(row)
            key = (name.meta_addr, row["sequence"], row["path"])
            if row["dir"] and depth < 12 and key not in seen and (row["size"] or not kind.startswith("EXT")):
                seen.add(key)
                visit(volume.open_dir(inode=name.meta_addr), row["path"], depth + 1)

    if not kind.startswith("FAT"):
        rows.append(measure({"path": "/", "id": volume.info.root_inum, "deleted": False}, volume.open_meta(inode=volume.info.root_inum)))
    visit(volume.open_dir(path="/"), "", 0)
    return kind, [row for row in rows if row["path"] != "/$OrphanFiles"]


class Span(io.RawIOBase):
    """One partition of a disk image as a file."""

    def __init__(self, data: bytes, offset: int, size: int):
        self.inner = io.BytesIO(data[offset:offset + size])

    def readable(self):
        return True

    def seekable(self):
        return True

    def read(self, size=-1):
        return self.inner.read(size)

    def seek(self, offset, whence=0):
        return self.inner.seek(offset, whence)

    def tell(self):
        return self.inner.tell()

    def get_size(self):
        return len(self.inner.getbuffer())


def filetime_ns(value: int) -> str | None:
    return str((value - 116444736000000000) * 100) if value else None


def content(entry) -> bytes:
    entry.seek(0)
    return entry.read(entry.size) if entry.size else b""


def check_ntfs(data: bytes, rows: list[dict], problems: list[str]) -> dict:
    """libfsntfs and dissect.ntfs against Sleuth Kit. Returns the $FILE_NAME times by record, which only libfsntfs shows."""
    volume, names, by_id = pyfsntfs.volume(), {}, {}
    volume.open_file_object(Span(data, 0, len(data)))
    for row in rows:
        if "known" not in row:
            by_id.setdefault(row["id"], row)
    checked = streams = 0
    for number in range(volume.number_of_file_entries):
        try:
            entry = volume.get_file_entry(number)
        except OSError:
            continue        # an unused record
        row = by_id.get(number)
        if entry.is_empty() or row is None or not entry.number_of_attributes:
            continue
        sequence = entry.file_reference >> 48
        if sequence != row["sequence"]:
            problems.append(f"record {number}: libfsntfs has sequence {sequence}, Sleuth Kit {row['sequence']}")
        times = [filetime_ns(value) for value in (entry.get_creation_time_as_integer(), entry.get_modification_time_as_integer(), entry.get_entry_modification_time_as_integer(), entry.get_access_time_as_integer())]
        if times != row["times"] or entry.is_allocated() != row["allocated"]:
            problems.append(f"record {number} {row['path']}: libfsntfs {times} {entry.is_allocated()}, Sleuth Kit {row['times']} {row['allocated']}")
        names[number] = [[filetime_ns(value) for value in (item.get_creation_time_as_integer(), item.get_modification_time_as_integer(), item.get_entry_modification_time_as_integer(), item.get_access_time_as_integer())] for item in entry.attributes if item.attribute_type == 0x30]
        checked += 1
        own = {stream["name"]: stream for stream in row["streams"]}
        for stream in [*([entry] if entry.has_default_data_stream() else []), *entry.alternate_data_streams]:
            name = "" if stream is entry else stream.name
            if name == "$Bad" or number == 0 or name not in own:
                continue
            if own[name]["sha256"] != sha(content(stream)):
                problems.append(f"record {number} {row['path']}:{name}: libfsntfs reads other content")
            streams += 1
    other, seen = NTFS(Span(data, 0, len(data))), 0
    for record in other.mft.segments():
        row = by_id.get(record.segment)
        if row is None or not record.filename or row["path"].startswith("/$OrphanFiles") or record.segment < 24:
            continue
        path = "/" + record.full_path().replace("\\", "/").lstrip("/")
        if row["deleted"]:        # its folder may be gone as well; dissect shows a broken reference there
            path, expected = path.rsplit("/", 1)[1], row["path"].rsplit("/", 1)[1]
        else:
            expected = row["path"]
        if path != expected and row["links"] < 2:
            problems.append(f"record {record.segment}: dissect.ntfs has the path {path}, Sleuth Kit {row['path']}")
        seen += 1
    pair = lambda value: f"{value.SegmentNumberLowPart + (value.SegmentNumberHighPart << 32)}-{value.SequenceNumber}"  # noqa: E731
    journal = [{"usn": item.record.Usn, "name": item.filename, "time": filetime_ns(item.record.TimeStamp), "reason": int(item.record.Reason), "file": pair(item.record.FileReferenceNumber), "parent": pair(item.record.ParentFileReferenceNumber)} for item in (other.usnjrnl.records() if other.usnjrnl else [])]
    return {"names": names, "journal": journal, "checks": {"libfsntfs": f"{checked} records and {streams} streams agree", "dissect.ntfs": f"{seen} paths agree, {len(journal)} change journal records"}}


def check_ext(data: bytes, rows: list[dict], problems: list[str], kind: str) -> dict:
    volume, deleted, checked, files = pyfsext.volume(), {}, 0, 0
    volume.open_file_object(Span(data, 0, len(data)))
    for row in rows:
        if row.get("known"):
            continue
        entry = volume.get_file_entry_by_inode(row["id"])
        times = [str(value) if value else None for value in (entry.get_creation_time_as_integer(), entry.get_modification_time_as_integer(), entry.get_inode_change_time_as_integer(), entry.get_access_time_as_integer())]
        same = times == row["times"]
        if kind != "EXT4":        # see KNOWN["extra inode part"]: only the seconds can be compared
            same = [value and value[:-9] for value in times[1:]] == [value and value[:-9] for value in row["times"][1:]] and row["times"][0] is None
            row["times"] = times
        if not same or (not row["dir"] and entry.size != row["size"]) or entry.owner_identifier != row["uid"] or entry.group_identifier != row["gid"] or entry.file_mode & 0o7777 != row["mode"] or entry.number_of_links != row["links"]:
            problems.append(f"inode {row['id']} {row['path']}: libfsext {times} {entry.size} {entry.owner_identifier} {entry.group_identifier} {entry.file_mode:o} {entry.number_of_links}, Sleuth Kit {row}")
        if entry.get_deletion_time_as_integer():
            deleted[row["id"]] = str(entry.get_deletion_time_as_integer() * 10**9)
        checked += 1
        if entry.file_mode & 0xF000 == 0x8000 and entry.size:
            if sha(content(entry)) != row["streams"][0]["sha256"]:
                problems.append(f"inode {row['id']} {row['path']}: libfsext reads other content")
            files += 1
        elif entry.file_mode & 0xF000 == 0xA000 and entry.size and row["link"] is None and sha(entry.symbolic_link_target.encode()) == row["streams"][0]["sha256"]:
            row["link"] = entry.symbolic_link_target        # see KNOWN["long link"]
        elif entry.file_mode & 0xF000 == 0xA000 and entry.symbolic_link_target != row["link"]:
            problems.append(f"inode {row['id']}: libfsext has the link target {entry.symbolic_link_target}, Sleuth Kit {row['link']}")
    other, seen = ExtFS(Span(data, 0, len(data))), 0
    for row in rows:
        if row["deleted"] or row["dir"] or not row["streams"] or row["link"]:
            continue
        file = other.get(row["path"])
        if file.inum != row["id"] or (row["mode"] and row["size"] and sha(file.open().read()) != row["streams"][0]["sha256"]):
            problems.append(f"{row['path']}: dissect.extfs reads inode {file.inum} or other content")
        seen += 1
    return {"dtimes": deleted, "checks": {"libfsext": f"{checked} inodes and the content of {files} files agree", "dissect.extfs": f"{seen} files agree"}}


def a_month_later(value: str | None) -> str | None:
    """What libfsfat makes of a date, see KNOWN["month"]."""
    if value is None:
        return None
    date = time.gmtime(int(value) // 10**9)
    return str(int(value) + calendar.monthrange(date.tm_year, date.tm_mon)[1] * 86400 * 10**9)


def check_fat(data: bytes, rows: list[dict], problems: list[str]) -> dict:
    volume, found = pyfsfat.volume(), {}
    volume.open_file_object(Span(data, 0, len(data)))

    def visit(entry, path: str):
        for index in range(entry.number_of_sub_file_entries):
            child = entry.get_sub_file_entry(index)
            found[f"{path}/{child.name}"] = child
            if child.file_attribute_flags & 0x10:
                visit(child, f"{path}/{child.name}")

    visit(volume.get_root_directory(), "")
    other, checked, seen = FATFS(Span(data, 0, len(data))), 0, 0
    for row in rows:
        if row["deleted"] or row["path"].startswith("/$"):
            continue
        entry = found.get(row["path"])
        if entry is None:
            problems.append(f"{row['path']}: libfsfat does not list it")
            continue
        times = [str(value * 10**7 + 315532800 * 10**9) if value else None for value in (entry.get_creation_time_as_integer(), entry.get_modification_time_as_integer(), entry.get_access_time_as_integer())]      # 10 ms since 1980
        if times != [a_month_later(row["times"][index]) for index in (0, 1, 3)]:
            problems.append(f"{row['path']}: libfsfat {times}, Sleuth Kit {row['times']}")
        if not row["dir"] and (entry.size != row["size"] or sha(content(entry)) != row["streams"][0]["sha256"]):
            problems.append(f"{row['path']}: libfsfat reads other content")
        checked += 1
        if not row["dir"]:
            if sha(other.get(row["path"]).open().read()) != row["streams"][0]["sha256"]:
                problems.append(f"{row['path']}: dissect.fat reads other content")
            seen += 1
    return {"checks": {"libfsfat": f"{checked} entries agree", "dissect.fat": f"{seen} files agree"}}


def read_volume(path: Path, data: bytes, offset: int, size: int, problems: list[str]) -> dict:
    kind, rows = sleuthkit(path, offset)
    part, own = data[offset:offset + size], []
    live = {row["id"] for row in rows if not row["deleted"]}
    for row in rows:
        if kind.startswith("EXT") and row["deleted"] and row["id"] in live:
            row["known"] = "reused inode"
        if kind == "NTFS" and row["deleted"] and row.get("allocated"):
            row["known"] = "reused record"
        if kind == "NTFS" and row["path"].startswith("/$OrphanFiles/") and row["id"] < 24:
            row["known"] = "reserved record"
        if kind.startswith("EXT") and row.get("link") and not row["streams"][0]["runs"]:
            row["skip"] = "short link"
        if any(stream["name"] == "$Bad" for stream in row.get("streams", [])):
            row["skip"] = "bad clusters"
    result = check_ntfs(part, rows, own) if kind.startswith("NTFS") else check_ext(part, rows, own, kind) if kind.startswith("EXT") else check_fat(part, rows, own)
    problems += [f"{path.name} at {offset}: {problem}" for problem in own]
    result["checks"] = {"Sleuth Kit": f"{len(rows)} names", **result["checks"]}
    lean = []
    for row in rows:
        # Values that go without saying stay out: not deleted, not a folder, allocated unless deleted, owner 0.
        plain = {"deleted": False, "dir": False, "allocated": not row["deleted"], "uid": 0, "gid": 0, "short": "", "link": None}
        row = {key: value for key, value in row.items() if key not in plain or value != plain[key]}
        if kind.startswith("NTFS"):
            row = {key: value for key, value in row.items() if key not in ("mode", "uid", "gid", "short")}
            if row["id"] in result["names"]:
                row["names"] = result["names"][row["id"]]
        elif not kind.startswith("EXT"):
            row = {key: value for key, value in row.items() if key not in ("mode", "uid", "gid", "links", "sequence")}
        else:
            row.pop("sequence", None)
            if row["id"] in result["dtimes"] and "known" not in row:
                row["dtime"] = result["dtimes"][row["id"]]
        lean.append(row)
    return {"offset": offset, "type": kind, "checks": result["checks"], "rows": lean, **({"journal": result["journal"]} if result.get("journal") else {})}


def partitions(path: Path) -> list[dict]:
    """The table as Sleuth Kit (mmls) lists it, with type and GUID from dissect.volume, which must find the same partitions."""
    found = [{"start": item.start, "sectors": item.len, "label": item.desc.decode()} for item in tsk.Volume_Info(tsk.Img_Info(str(path))) if int(item.flags) == int(tsk.TSK_VS_PART_FLAG_ALLOC)]
    with open(path, "rb") as file:
        disk = Disk(file)
        other = {item.offset // 512: item for item in disk.partitions}
        for item in found:
            twin = other.pop(item["start"], None)
            short = 1 if twin is not None and twin.guid else 0        # see KNOWN["last sector"]
            if twin is None or twin.size // 512 + short != item["sectors"] or (short and twin.name != item["label"]):
                raise SystemExit(f"{path.name}: dissect.volume reads {twin} for {item}")
            item["type"] = str(twin.type).upper() if short else twin.type
            if short:
                item["guid"] = str(twin.guid).upper()
        if other:
            raise SystemExit(f"{path.name}: only dissect.volume lists {other}")
    return found


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--e2fsprogs", type=Path, help="build directory of e2fsprogs")
    parser.add_argument("--ntfsprogs", type=Path, help="directory with mkntfs and ntfsfix")
    parser.add_argument("--populate", type=Path, help="compiled golden/disk/foreign-ntfs.c")
    parser.add_argument("--renew", action="store_true", help="make the foreign images again (macOS, needs the three options above)")
    args = parser.parse_args()
    last = json.loads((OUT / "golden.json").read_text()) if (OUT / "golden.json").exists() else {"samples": {}, "tools": {}}
    problems: list[str] = []
    samples: dict[str, dict] = {}
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        images: dict[str, tuple[bytes, Image | None]] = {}
        for name, build in OWN.items():
            image = build()
            if build().data != image.data:
                problems.append(f"{name}: two runs give different bytes")
            images[name] = (image.data, image)
        made = foreign(args, work) if args.renew else {path.name.removesuffix(".img.gz"): gzip.decompress(path.read_bytes()) for path in sorted(OUT.glob("foreign-*.img.gz"))}
        images |= {name: (data, None) for name, data in made.items()}
        for name, (data, image) in images.items():
            path = work / f"{name}.img"
            path.write_bytes(data)
            disk = data[510:512] == b"\x55\xAA" and data[0] not in (0xEB, 0xE9)       # boot sectors of volumes start with a jump
            entry = {"file": f"{name}.img.gz", "size": len(data), "sha256": sha(data)}
            if disk:
                entry["partitions"] = partitions(path)
                entry["volumes"] = [read_volume(path, data, item["start"] * 512, item["sectors"] * 512, problems) for item in entry["partitions"]]
                if platform.system() == "Darwin" and name.endswith("gpt"):
                    table = subprocess.run(["hdiutil", "pmap", str(path)], capture_output=True, text=True, check=False)
                    entry["checks"] = {"hdiutil pmap": "lists the same partitions"}
                    absent = [item for item in entry["partitions"] if str(item["start"]) not in table.stdout]
                    if table.returncode or absent:
                        problems.append(f"{name}: hdiutil pmap does not show {absent}: {table.stdout}{table.stderr}")
            else:
                entry["volumes"] = [read_volume(path, data, 0, len(data), problems)]
            for volume in entry["volumes"]:
                piece = work / "piece.img"
                piece.write_bytes(data[volume["offset"]:volume["offset"] + (len(data) if not disk else next(item["sectors"] for item in entry["partitions"] if item["start"] * 512 == volume["offset"]) * 512)])
                family, command = volume["type"][:3], None
                if family == "EXT" and args.e2fsprogs:
                    command = [args.e2fsprogs / "e2fsck/e2fsck", "-fn", piece]
                elif family == "NTF" and args.ntfsprogs:
                    command = [args.ntfsprogs / "ntfsfix", "-n", piece]
                elif family == "FAT" and shutil.which("fsck_msdos"):
                    command = ["fsck_msdos", "-n", piece]
                if command:
                    done = subprocess.run([str(part) for part in command], capture_output=True, text=True, check=False)
                    if done.returncode and not (name.startswith("foreign-ext")):       # debugfs leaves the counters of deleted files behind
                        problems.append(f"{name}: {Path(command[0]).name} reports {done.stdout[-600:]}{done.stderr[-300:]}")
                    elif not done.returncode:
                        volume["checks"][Path(command[0]).name] = "clean"
            if image:
                entry["written"] = [{"ref": image.ref(item["path"], item["deleted"]), **{key: item[key] for key in ("deleted", "dir", "sha256") if item[key]}} for item in image.files if not (item["dir"] and not item["deleted"])]
                entry["stray"] = [{"offset": offset, "length": length, "sha256": sha(data[offset:offset + length])} for offset, length in image.stray]
            samples[name] = entry
            (OUT / entry["file"]).write_bytes(gzip.compress(data, 9, mtime=0))
        packed = wrapped({name: data for name, (data, _) in images.items()}, work, problems)
    if problems:
        raise SystemExit("\n".join(problems[:40]))
    version = importlib.metadata.version
    tools = {**last["tools"], "Sleuth Kit (pytsk3)": f"{tsk.TSK_VERSION_STR} ({version('pytsk3')})", "libfsntfs": pyfsntfs.get_version(), "libfsext": pyfsext.get_version(), "libfsfat": pyfsfat.get_version(), "libewf": pyewf.get_version(), "libvmdk": pyvmdk.get_version(), "libvhdi": pyvhdi.get_version(), **{name: version(name) for name in ("dissect.ntfs", "dissect.extfs", "dissect.fat", "dissect.volume")}}
    if args.e2fsprogs:
        tools["e2fsprogs (e2fsck, mke2fs, debugfs)"] = subprocess.run([str(args.e2fsprogs / "e2fsck/e2fsck"), "-V"], capture_output=True, text=True, check=False).stderr.split()[1]
    if args.ntfsprogs:
        tools["ntfs-3g (ntfsfix, mkntfs, libntfs-3g)"] = subprocess.run([str(args.ntfsprogs / "ntfsfix"), "-V"], capture_output=True, text=True, check=False).stdout.split()[1].strip("v")
    if platform.system() == "Darwin":
        tools["macOS (hdiutil, fsck_msdos, sips)"] = platform.mac_ver()[0]
    golden = {"tools": tools, "known": KNOWN, "samples": samples, "wrapped": packed}
    (OUT / "golden.json").write_text(compact(golden) + "\n")        # one line per entry keeps the file readable and small
    print(f"{len(samples)} samples, {sum(path.stat().st_size for path in OUT.iterdir()):,} bytes. Tools: {tools}")
    for name, entry in samples.items():
        print(f"  {name:20} {(OUT / entry['file']).stat().st_size:>8,}  " + "; ".join(f"{volume['type']} {volume['checks']}" for volume in entry["volumes"]))
    for entry in packed:
        print(f"  {entry['file']:40} {(OUT / entry['file']).stat().st_size:>8,}  {entry['checks']}")


def compact(value, depth: int = 0) -> str:
    """JSON with one line per list item from the fourth level on."""
    if depth < 5 and isinstance(value, dict) and value:
        return "{\n" + ",\n".join(f"{' ' * (depth + 1)}{json.dumps(key, ensure_ascii=False)}: {compact(item, depth + 1)}" for key, item in value.items()) + f"\n{' ' * depth}}}"
    if depth < 6 and isinstance(value, list) and value and isinstance(value[0], (dict, list)):
        return "[\n" + ",\n".join(f"{' ' * (depth + 1)}{compact(item, depth + 1) if isinstance(item, dict) and 'rows' in item else json.dumps(item, ensure_ascii=False, separators=(',', ':'))}" for item in value) + f"\n{' ' * depth}]"
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
