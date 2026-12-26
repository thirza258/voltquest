"""Disk images written from their on-disk layouts: FAT12/16, NTFS and ext4 volumes, MBR and GPT partition tables.

Nothing is formatted or mounted, so a case decides every timestamp, cluster, metadata address and remnant::

    volume = ntfs([File("/Users/ana/plan.txt", b"...", created=t1, deleted=t2)], size=2 << 20, created=t0)
    disk = gpt([Part(volume, "basic-data", name="Data")], disk_size=4 << 20)
    evidence = disk.data                                  # bytes for case.evidence(...)
    ref = f"EV-001:{disk.ref('/p1')}:{volume.ref('/Users/ana/plan.txt')}"

Files are written in list order, which stands for time: a cluster freed by a deletion is reused only when a later file names
it with ``over``, and a directory slot, MFT record or inode only with ``reuse``. The same input gives the same bytes on every
Python version. ``crosscheck/disk.py`` opens the output with Sleuth Kit, the libyal readers, dissect, e2fsck and ntfsprogs.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import struct
import unicodedata
import uuid as uuids
import zlib
from dataclasses import dataclass, field, replace

from .clock import UTC, dos, filetime, micros, unix

SECTOR = 512


@dataclass
class File:
    """One file or directory. Missing parents are created. Times default to created <- volume, modified <- created, accessed and
    changed <- modified. A directory counts as modified when something in it was created or deleted (on FAT it does not).
    The path "/" sets times, owner, permissions and streams of the root directory itself (NTFS and ext4)."""
    path: str
    data: bytes = b""
    dir: bool = False
    created: dt.datetime | None = None
    modified: dt.datetime | None = None
    accessed: dt.datetime | None = None
    changed: dt.datetime | None = None      # NTFS record change, ext4 inode change; FAT has no such field
    deleted: dt.datetime | bool = False     # the time matters on ext4 (dtime) and for the journal
    over: str | None = None                 # write onto the clusters of this deleted file: they were reused
    over_at: int = 0                        # ... starting at this cluster of it (0 = its first cluster)
    reuse: str | None = None                # take the directory slot (FAT), MFT record (NTFS) or inode (ext4) of it
    runs: tuple[int, ...] = ()              # fragmentation: clusters in each leading run; one cluster stays free after each
    slack: bytes = b""                      # older bytes left behind the end of the file, from the next sector boundary
    attributes: str = ""                    # r, h, s, a (FAT and NTFS)
    short: str | None = None                # FAT: the 8.3 alias, when the generated one will not do
    names: dict | None = None               # NTFS: $FILE_NAME times (created, modified, changed, accessed); default: created
    streams: dict[str, bytes] = field(default_factory=dict)  # NTFS alternate data streams
    owner: str | None = None                # NTFS: owner SID
    resident: bool | None = None            # NTFS: False keeps small content out of the MFT record
    mode: int | None = None                 # ext4: permission bits
    uid: int = 0
    gid: int = 0
    link: str | None = None                 # ext4: symbolic link target


@dataclass
class Image:
    """A volume or a disk: its bytes, and what a case needs to cite entries and hidden data in it."""
    data: bytes
    type: str
    label: str
    unit: int
    info: dict
    files: list[dict]        # path, shown, id, deleted, dir, size, extents, resident, and sha256 of the content as it was written
    stray: list[tuple[int, int]] = field(default_factory=list)  # (offset, length) of data without an owner

    def find(self, path: str, deleted: bool | None = None) -> dict:
        """The entry written for ``path``: the live one, or else the last deleted one."""
        found = [item for item in self.files if item["path"] == path and (deleted is None or item["deleted"] == deleted)]
        if not found:
            raise KeyError(f"{path} is not in this image")
        return ([item for item in found if not item["deleted"]] or found)[-1]

    def ref(self, path: str, deleted: bool | None = None) -> str:
        """The path as the reader lists it, with the metadata address when the entry is deleted."""
        item = self.find(path, deleted)
        return f"{item['shown']}#{item['id']}" if item["deleted"] else item["shown"]


class _Node:
    def __init__(self, file: File, parent: "_Node | None", name: str):
        self.file, self.parent, self.name = file, parent, name
        self.children: list[_Node] = []
        self.runs: list[tuple[int, int]] = []
        self.over: _Node | None = None
        self.reuse: _Node | None = None
        self.taken = False       # its slot, record or inode belongs to a later file now

    @property
    def clusters(self) -> list[int]:
        return [first + i for first, count in self.runs for i in range(count)]


def _touched(node: _Node, moment: dt.datetime | None = None) -> dt.datetime:
    """The last change of a directory up to a moment."""
    seen = [node.file.created, *(time for child in node.children for time in (child.file.created, child.file.deleted) if isinstance(time, dt.datetime))]
    return max(time for time in seen if moment is None or time <= moment or time is seen[0])


def _tree(files: list[File | dict], created: dt.datetime, fat: bool = False) -> tuple[_Node, list[_Node]]:
    root = _Node(File("/", dir=True, created=created), None, "")
    nodes: list[_Node] = []
    latest: dict[str, _Node] = {"": root}

    def add(file: File):
        path = "/" + file.path.strip("/")
        if path == "/":
            if fat or file.data or file.deleted or file.link:
                raise ValueError("/ is the root directory: FAT stores nothing about it, and elsewhere it cannot be deleted or have content")
            root.file = replace(file, path=path, dir=True, created=file.created or created)
            return
        folder, _, name = path.rpartition("/")
        if folder not in latest:
            add(File(folder, dir=True, created=created))
        parent = latest[folder]
        if parent.file.deleted and not file.deleted:
            raise ValueError(f"{path}: its directory is deleted, so it cannot be a live file")
        if path in latest and not latest[path].file.deleted and not file.deleted:
            raise ValueError(f"{path} is listed twice")
        node = _Node(file, parent, name)
        for role in ("over", "reuse"):
            if target := getattr(file, role):
                old = latest.get("/" + target.strip("/"))
                if old is None or not old.file.deleted:
                    raise ValueError(f"{path}: {role} needs a deleted file listed before it, not {target}")
                setattr(node, role, old)
        if node.reuse:
            node.reuse.taken = True
        file.created = file.created or created
        parent.children.append(node)
        nodes.append(node)
        latest[path] = node

    for item in files:
        add(File(**item) if isinstance(item, dict) else replace(item))
    for node in [root, *nodes]:
        file = node.file
        file.modified = file.modified or (_touched(node) if file.dir and not fat else file.created)
        file.accessed = file.accessed or file.modified
        file.changed = file.changed or file.modified
    return root, nodes


class _Space:
    """Clusters of a volume, handed out front to back. Freed clusters stay untouched until a file is written ``over`` them."""

    def __init__(self, first: int, end: int):
        self.next, self.end = first, end
        self.owner: dict[int, _Node | None] = {}

    def take(self, count: int, node: _Node | None = None) -> list[tuple[int, int]]:
        chosen: list[int] = []
        if node and node.over:
            chosen = node.over.clusters[node.file.over_at:][:count]
        pieces, left = list(node.file.runs) if node else [], count - len(chosen)
        while left > 0:
            size = min(left, pieces.pop(0)) if pieces else left
            if self.next + size > self.end:
                raise ValueError("the volume is too small for its files")
            chosen += range(self.next, self.next + size)
            left -= size
            self.next += size + (1 if left else 0)
        runs: list[tuple[int, int]] = []
        for cluster in chosen:
            self.owner[cluster] = node
            if runs and runs[-1][0] + runs[-1][1] == cluster:
                runs[-1] = (runs[-1][0], runs[-1][1] + 1)
            else:
                runs.append((cluster, 1))
        return runs

    def used(self) -> set[int]:
        return {cluster for cluster, node in self.owner.items() if node is None or not node.file.deleted}


class _Canvas:
    """Volume bytes addressed by cluster."""

    def __init__(self, size: int, unit: int, base: int = 0):
        self.image, self.unit, self.base = bytearray(size), unit, base

    def at(self, cluster: int) -> int:
        return self.base + cluster * self.unit

    def extents(self, runs: list[tuple[int, int]], size: int | None = None) -> list[list[int]]:
        out, left = [], size
        for first, count in runs:
            length = count * self.unit if left is None else min(left, count * self.unit)
            if length > 0:
                out.append([self.at(first), length])
            left = None if left is None else left - length
        return out

    def write(self, runs: list[tuple[int, int]], data: bytes, slack: bytes = b"", fill: bool = False):
        """Content as an operating system leaves it: the last sector is padded with zeros, later sectors of the cluster
        keep what was there before. ``slack`` puts chosen bytes into those sectors; ``fill`` clears them (metadata)."""
        room = sum(count for _, count in runs) * self.unit
        padded = data + bytes(-len(data) % SECTOR)
        if slack:
            if len(padded) + len(slack) > room:
                raise ValueError(f"{len(slack)} bytes of slack do not fit: {room - len(padded)} are free after the last sector")
            padded += slack
        if fill:
            padded = padded.ljust(room, b"\0")
        position = 0
        for first, count in runs:
            part = padded[position:position + count * self.unit]
            self.image[self.at(first):self.at(first) + len(part)] = part
            position += count * self.unit

    def scatter(self, space: _Space, stray) -> list[tuple[int, int]]:
        """Data without any metadata, for carving: ``bytes`` go to the next free clusters, ``(cluster, bytes)`` to a chosen one."""
        placed = []
        for item in stray:
            first, data = item if isinstance(item, tuple) else (None, item)
            count = -(-len(data) // self.unit)
            if first is None:
                first = space.next + 1
                space.next = first + count
            if first + count > space.end or space.used() & set(range(first, first + count)):
                raise ValueError(f"stray data does not fit into free clusters at {first}")
            self.image[self.at(first):self.at(first) + len(data)] = data
            placed.append((self.at(first), len(data)))
        return placed


def _shown(node: _Node, name) -> str:
    """The path in the reader: a deleted entry whose directory's own metadata was reused is an orphan."""
    if node.parent is None:
        return ""
    if node.parent.file.deleted and node.parent.taken:
        return f"/$OrphanFiles/{name(node)}"
    return f"{_shown(node.parent, name)}/{name(node)}"


# -- NTFS --------------------------------------------------------------------------------------------------------------

USN_REASONS = {
    "DATA_OVERWRITE": 0x1, "DATA_EXTEND": 0x2, "DATA_TRUNCATION": 0x4, "NAMED_DATA_OVERWRITE": 0x10, "NAMED_DATA_EXTEND": 0x20, "NAMED_DATA_TRUNCATION": 0x40,
    "FILE_CREATE": 0x100, "FILE_DELETE": 0x200, "EA_CHANGE": 0x400, "SECURITY_CHANGE": 0x800, "RENAME_OLD_NAME": 0x1000, "RENAME_NEW_NAME": 0x2000,
    "INDEXABLE_CHANGE": 0x4000, "BASIC_INFO_CHANGE": 0x8000, "HARD_LINK_CHANGE": 0x10000, "COMPRESSION_CHANGE": 0x20000, "ENCRYPTION_CHANGE": 0x40000,
    "OBJECT_ID_CHANGE": 0x80000, "REPARSE_POINT_CHANGE": 0x100000, "STREAM_CHANGE": 0x200000, "TRANSACTED_CHANGE": 0x400000, "INTEGRITY_CHANGE": 0x800000, "CLOSE": 0x80000000,
}
_RECORD, _INDEX = 1024, 4096
_SI, _FN, _SD, _VOLUME_NAME, _VOLUME_INFO, _DATA, _ROOT, _ALLOCATION, _BITMAP = 0x10, 0x30, 0x50, 0x60, 0x70, 0x80, 0x90, 0xA0, 0xB0
_ATTRDEF = [
    ("$STANDARD_INFORMATION", 0x10, 0x40, 0x30, 0x48), ("$ATTRIBUTE_LIST", 0x20, 0x80, 0, -1), ("$FILE_NAME", 0x30, 0x42, 0x44, 0x242), ("$OBJECT_ID", 0x40, 0x40, 0, 0x100),
    ("$SECURITY_DESCRIPTOR", 0x50, 0x80, 0, -1), ("$VOLUME_NAME", 0x60, 0x40, 2, 0x100), ("$VOLUME_INFORMATION", 0x70, 0x40, 0xC, 0xC), ("$DATA", 0x80, 0, 0, -1),
    ("$INDEX_ROOT", 0x90, 0x40, 0, -1), ("$INDEX_ALLOCATION", 0xA0, 0x80, 0, -1), ("$BITMAP", 0xB0, 0x80, 0, -1), ("$REPARSE_POINT", 0xC0, 0x80, 0, 0x4000),
    ("$EA_INFORMATION", 0xD0, 0x40, 8, 8), ("$EA", 0xE0, 0, 0, 0x10000), ("$LOGGED_UTILITY_STREAM", 0x100, 0x80, 0, 0x10000),
]


def _upcase() -> list[int]:
    """Upper-case mapping of UTF-16 units. Limited to characters of Unicode 3.2, whose simple mappings no longer change, so
    every Python version builds the same table. Windows versions each ship a slightly different one."""
    old, table = unicodedata.ucd_3_2_0, list(range(65536))
    for code in range(65536):
        upper = chr(code).upper()
        if len(upper) == 1 and ord(upper) < 65536 and old.category(chr(code)) != "Cn" and old.category(upper) != "Cn":
            table[code] = ord(upper)
    return table


def _units(name: str) -> list[int]:
    raw = name.encode("utf-16-le")
    return list(struct.unpack(f"<{len(raw) // 2}H", raw))


def _pad8(data: bytes) -> bytes:
    return data + bytes(-len(data) % 8)


def _signed(value: int) -> bytes:
    return value.to_bytes((value if value >= 0 else ~value).bit_length() // 8 + 1, "little", signed=True)


def _mapping_pairs(runs: list[tuple[int | None, int]]) -> bytes:
    """NTFS data runs: length and signed distance from the previous run; a run without a distance is sparse."""
    out, previous = b"", 0
    for lcn, count in runs:
        length = _signed(count)
        if lcn is None:
            out += bytes([len(length)]) + length
            continue
        step, previous = _signed(lcn - previous), lcn
        out += bytes([len(step) << 4 | len(length)]) + length + step
    return out + b"\0"


def _fixup(block: bytearray, at: int, number: int = 1) -> bytes:
    """Update sequence array: the last two bytes of every sector are swapped for a counter that detects torn writes."""
    struct.pack_into("<H", block, at, number)
    for index in range(len(block) // SECTOR):
        end = (index + 1) * SECTOR - 2
        block[at + 2 + index * 2:at + 4 + index * 2] = block[end:end + 2]
        struct.pack_into("<H", block, end, number)
    return bytes(block)


class _Record:
    def __init__(self, number: int, sequence: int, *, flags: int = 1, links: int = 1):
        self.number, self.sequence, self.flags, self.links = number, sequence, flags, links
        self.attributes: list[tuple[int, list[int], int, bytes]] = []

    def _add(self, kind: int, name: str, build):
        instance = len(self.attributes)
        self.attributes.append((kind, _units(name), instance, build(instance)))

    def resident(self, kind: int, value: bytes, name: str = "", indexed: int = 0):
        label = name.encode("utf-16-le")
        start = 24 + len(_pad8(label))
        body = _pad8(label) + _pad8(value)
        self._add(kind, name, lambda instance: struct.pack("<IIBBHHHIHBB", kind, 24 + len(body), 0, len(name), 24, 0, instance, len(value), start, indexed, 0) + body)

    def stream(self, kind: int, runs: list[tuple[int | None, int]], size: int, unit: int, name: str = "", *, initialized: int | None = None, sparse: bool = False):
        label, head = _pad8(name.encode("utf-16-le")), 72 if sparse else 64
        clusters = sum(count for _, count in runs)
        body = label + _pad8(_mapping_pairs(runs))
        real = struct.pack("<Q", sum(count for lcn, count in runs if lcn is not None) * unit) if sparse else b""
        self._add(kind, name, lambda instance: struct.pack("<IIBBHHHqqHB5xQQQ", kind, head + len(body), 1, len(name), head, 0x8000 if sparse else 0, instance, 0, clusters - 1, head + len(label), 0, clusters * unit, size, size if initialized is None else initialized) + real + body)

    @property
    def size(self) -> int:
        return 56 + sum(len(item[3]) for item in self.attributes) + 8

    def pack(self) -> bytes:
        if self.size > _RECORD:
            raise ValueError(f"MFT record {self.number} needs {self.size} bytes; $ATTRIBUTE_LIST is not written, so keep names and streams shorter")
        block = bytearray(_RECORD)
        struct.pack_into("<4sHHQHHHHIIQHHI", block, 0, b"FILE", 48, 3, 0, self.sequence, self.links, 56, self.flags, self.size, _RECORD, 0, len(self.attributes), 0, self.number)
        at = 56
        for *_, raw in sorted(self.attributes, key=lambda item: item[:3]):
            block[at:at + len(raw)] = raw
            at += len(raw)
        struct.pack_into("<I", block, at, 0xFFFFFFFF)
        return _fixup(block, 48)


def _sid(text: str) -> bytes:
    _, revision, authority, *parts = text.split("-")
    return struct.pack("<BB", int(revision), len(parts)) + int(authority).to_bytes(6, "big") + b"".join(struct.pack("<I", int(part)) for part in parts)


def _descriptor(owner: str) -> bytes:
    """Self-relative security descriptor: the owner, SYSTEM and Administrators have full control, Users may read."""
    aces = b""
    for mask, name in ((0x1F01FF, owner), (0x1F01FF, "S-1-5-18"), (0x1F01FF, "S-1-5-32-544"), (0x1200A9, "S-1-5-32-545")):
        sid = _sid(name)
        aces += struct.pack("<BBHI", 0, 3, 8 + len(sid), mask) + sid
    acl = struct.pack("<BBHHH", 2, 0, 8 + len(aces), 4, 0) + aces
    person, group = _sid(owner), _sid("S-1-5-32-544")
    return struct.pack("<BBHIIII", 1, 0, 0x8004, 20 + len(acl), 20 + len(acl) + len(person), 0, 20) + acl + person + group


def _sds(owners: list[str]) -> tuple[bytes, list[bytes], list[bytes]]:
    """$Secure: the $SDS stream (descriptors, repeated at 256 KB) and the $SII (id) and $SDH (hash) index entries."""
    stream, by_id, by_hash = b"", [], []
    for index, owner in enumerate(owners):
        body, ident = _descriptor(owner), 0x100 + index
        digest = 0
        for (word,) in struct.iter_unpack("<I", body[:len(body) // 4 * 4]):
            digest = (word + ((digest << 3) | (digest >> 29))) & 0xFFFFFFFF
        head = struct.pack("<IIQI", digest, ident, len(stream), 20 + len(body))
        stream += (head + body).ljust(-(-(20 + len(body)) // 16) * 16, b"\0")
        by_id.append(struct.pack("<HHIHHHHI", 20, 20, 0, 40, 4, 0, 0, ident) + head)
        by_hash.append((digest, struct.pack("<HHIHHHHII", 24, 20, 0, 48, 8, 0, 0, digest, ident) + head + b"I\0I\0"))
    return stream, by_id, [entry for _, entry in sorted(by_hash)]


def _index_root(kind: int, collation: int, entries: list[bytes], unit: int, child: int | None = None) -> bytes:
    """$INDEX_ROOT. With ``child`` the entries continue in $INDEX_ALLOCATION and the last entry points to that block."""
    body = b"".join(entries) + (struct.pack("<QHHHHQ", 0, 24, 0, 3, 0, child) if child is not None else struct.pack("<QHHHH", 0, 16, 0, 2, 0))
    return struct.pack("<IIIB3x", kind, collation, _INDEX, _INDEX // unit) + struct.pack("<IIIB3x", 16, 16 + len(body), 16 + len(body), int(child is not None)) + body


def _index_block(vcn: int, entries: list[bytes], stale: list[bytes]) -> tuple[bytes, list[bytes]]:
    """One $INDEX_ALLOCATION block. Entries of deleted files stay behind the end marker (index slack) while there is room."""
    body = b"".join(entries) + struct.pack("<QHHHH", 0, 16, 0, 2, 0)
    block = bytearray(_INDEX)
    struct.pack_into("<4sHHQQ", block, 0, b"INDX", 40, _INDEX // SECTOR + 1, 0, vcn)
    struct.pack_into("<IIIB3x", block, 24, 40, 40 + len(body), _INDEX - 24, 0)
    block[64:64 + len(body)] = body
    at, kept = 64 + len(body), []
    for entry in stale:
        if at + len(entry) <= _INDEX:
            block[at:at + len(entry)] = entry
            at += len(entry)
            kept.append(entry)
    return _fixup(block, 40), kept


def _legal_dos(name: str) -> bool:
    stem, _, extension = name.partition(".")
    return 0 < len(stem) <= 8 and len(extension) <= 3 and "." not in extension and all(c.isascii() and (c.isalnum() or c in "!#$%&'()-@^_`{}~") for c in stem + extension)


def ntfs(files: list[File | dict], *, size: int, created: dt.datetime, label: str = "", serial: int = 0x5A3C71E29B40D816, cluster: int = 4096, first_record: int = 64,
         log_size: int = 65536, usn: list[dict] | None = None, usn_start: int = 0, owner: str = "S-1-5-18", stray=()) -> Image:
    """An NTFS 3.1 volume. ``usn`` lists change-journal entries in time order: ``{"path", "reason": "FILE_CREATE|CLOSE", "time"}``
    with optional ``name`` (a name the file had then) and ``entry``/``parent`` as ``(record, sequence)`` for files that are
    gone from the MFT. ``usn_start`` is the first USN; the part of $J before it is sparse, as on a volume that has been in use.

    Not modelled: $LogFile holds no transactions (filled with 0xFF, which ntfs-3g and Windows treat as an empty log), 8.3
    aliases, $ATTRIBUTE_LIST, compression and encryption."""
    unit, upcase = cluster, _upcase()
    total = size // SECTOR - 1                          # the last sector holds the backup boot sector
    count = total * SECTOR // unit
    root, nodes = _tree(files, created)
    canvas, space = _Canvas(size, unit), _Space(0, count)
    need = lambda length: max(1, -(-length // unit))    # noqa: E731

    # Record numbers and sequence numbers. A deletion adds one to the sequence, so a reused record is always distinguishable.
    root.id, root.sequence, following = 5, 5, first_record
    for node in nodes:
        if node.reuse:
            node.id, node.sequence = node.reuse.id, node.reuse.sequence + 1
        else:
            node.id, node.sequence, following = following, 1, following + 1
    records = -(-(following + 4) // 8) * 8
    if first_record < 28:
        raise ValueError("records below 28 belong to the system")
    if unit > _INDEX:
        raise ValueError("Sleuth Kit 4.15 shows garbled names when a cluster is larger than an index block (4096 bytes); use a smaller cluster")

    owners = [owner] + sorted({node.file.owner for node in [root, *nodes] if node.file.owner} - {owner})
    sds, by_id, by_hash = _sds(owners)
    attrdef = b"".join(struct.pack("<128sIIIIqq", name.encode("utf-16-le"), kind, 0, int(kind == 0x30), flags, low, high) for name, kind, flags, low, high in _ATTRDEF).ljust(2560, b"\0")
    table = struct.pack("<65536H", *upcase)
    system = {name: space.take(need(length)) for name, length in (("$Boot", 8192), ("$MFTMirr", 4 * _RECORD), ("$LogFile", log_size), ("$AttrDef", len(attrdef)), ("$Bitmap", -(-count // 64) * 8), ("$UpCase", len(table)), ("$SDS", len(sds)), ("$SDS2", len(sds)), ("$MFT", records * _RECORD), ("$MFTBitmap", -(-records // 64) * 8))}
    canvas.write(system["$LogFile"], b"\xFF" * (need(log_size) * unit))
    canvas.write(system["$AttrDef"], attrdef)
    canvas.write(system["$UpCase"], table)
    canvas.write(system["$SDS"], sds)
    canvas.write(system["$SDS2"], sds)

    def reference(node: _Node) -> int:
        return node.id | node.sequence << 48

    def file_name(node: _Node, times, allocated: int, length: int) -> bytes:
        flags = (0x10000000 if node.file.dir else 0x20) | _flags(node.file.attributes)
        return struct.pack("<Q4QQQIIBB", reference(node.parent), *times, allocated, length, flags, 0, len(_units(node.name)), 3 if _legal_dos(node.name) else 1) + node.name.encode("utf-16-le")

    def standard(node: _Node) -> tuple:
        file = node.file
        return filetime(file.created), filetime(file.modified), filetime(file.changed), filetime(file.accessed)

    # Content. Small files stay in the record, as on Windows; larger ones get clusters in list order.
    for node in [*nodes, root]:
        file, length = node.file, len(node.file.data)
        node.streams, fixed = {}, 56 + 96 + len(_pad8(bytes(24 + 66 + 2 * len(_units(node.name))))) + 8
        for name, data in file.streams.items():
            if len(data) > 400:
                runs = space.take(need(len(data)))
                canvas.write(runs, data)
                for run_first, run_count in runs:
                    space.owner.update({run_first + i: node for i in range(run_count)})
                node.streams[name] = runs
            fixed += 24 + len(_pad8(name.encode("utf-16-le"))) + (len(_pad8(data)) if len(data) <= 400 else 64)
        node.resident = not file.dir and file.resident is not False and not file.over and not file.runs and not file.slack and fixed + 24 + length + 8 <= _RECORD
        if not file.dir and not node.resident and length:
            node.runs = space.take(need(length), node)
            canvas.write(node.runs, file.data, file.slack)

    # Change journal. Records do not cross a 4 KB page, and each one stores its own offset in $J as its USN.
    journal, positions = bytearray(), {}
    if usn_start % max(unit, 4096):
        raise ValueError("usn_start must be a multiple of 4096 and of the cluster size")
    for event in usn or []:
        node = _event_node(root, nodes, event)
        name = (event.get("name") or (node.name if node else event["path"].rpartition("/")[2])).encode("utf-16-le")
        entry = event["entry"][0] | event["entry"][1] << 48 if event.get("entry") else reference(node)
        parent = event["parent"][0] | event["parent"][1] << 48 if event.get("parent") else reference(node.parent)
        reason = event["reason"] if isinstance(event["reason"], int) else sum(USN_REASONS[part.strip()] for part in event["reason"].split("|"))
        length = -(-(60 + len(name)) // 8) * 8
        if len(journal) % 4096 + length > 4096:
            journal += bytes(-len(journal) % 4096)
        position = usn_start + len(journal)
        journal += struct.pack("<IHHQQqQIIIIHH", length, 2, 0, entry, parent, position, filetime(event["time"]), reason, 0, 0, 0x10 if node and node.file.dir else 0x20, len(name), 60).ljust(60, b"\0") + name + bytes(length - 60 - len(name))
        if node:
            positions[node] = position

    # System records.
    mft: dict[int, _Record] = {}
    stamp = (filetime(created),) * 4

    def system_record(number: int, name: str, *, parent: int = 5 | 5 << 48, flags: int = 1, length: int = 0, allocated: int = 0, folder: bool = False, sequence: int | None = None) -> tuple[_Record, bytes]:
        record = mft[number] = _Record(number, (number or 1) if sequence is None else sequence, flags=flags)
        value = struct.pack("<Q4QQQIIBB", parent, *stamp, allocated, length, 0x06 | (0x10000000 if folder else 0) | (0x20000000 if flags & 8 else 0), 0, len(name), 3) + name.encode("utf-16-le")
        record.resident(_SI, struct.pack("<4QIIIIIIQQ", *stamp, 0x06 | (0x20000000 if flags & 8 else 0), 0, 0, 0, 0, 0x100, 0, 0))
        record.resident(_FN, value, indexed=1)
        return record, _index_entry(number | record.sequence << 48, value)

    top: list[tuple[str, bytes]] = []
    for number, name in ((0, "$MFT"), (1, "$MFTMirr"), (2, "$LogFile"), (4, "$AttrDef"), (6, "$Bitmap"), (7, "$Boot"), (10, "$UpCase")):
        length = {"$MFT": records * _RECORD, "$MFTMirr": 4 * _RECORD, "$LogFile": need(log_size) * unit, "$AttrDef": len(attrdef), "$Bitmap": -(-count // 64) * 8, "$Boot": 8192, "$UpCase": len(table)}[name]
        record, entry = system_record(number, name, length=length, allocated=need(length) * unit)
        record.stream(_DATA, system[name], length, unit)
        top.append((name, entry))
    mft[0].stream(_BITMAP, system["$MFTBitmap"], -(-records // 64) * 8, unit)
    record, entry = system_record(3, "$Volume")
    record.resident(_VOLUME_NAME, label.encode("utf-16-le"))
    record.resident(_VOLUME_INFO, struct.pack("<QBBH", 0, 3, 1, 0))
    record.resident(_DATA, b"")
    top.append(("$Volume", entry))
    record, entry = system_record(8, "$BadClus")
    record.resident(_DATA, b"")
    record.stream(_DATA, [(None, count)], count * unit, unit, "$Bad", initialized=0)
    top.append(("$BadClus", entry))
    record, entry = system_record(9, "$Secure", flags=9)
    gap = 0x40000 // unit - len(_clusters(system["$SDS"]))
    record.stream(_DATA, [*system["$SDS"], (None, gap), *system["$SDS2"]], 0x40000 + len(sds), unit, "$SDS", sparse=True)
    record.resident(_ROOT, _index_root(0, 0x12, by_hash, unit), "$SDH")
    record.resident(_ROOT, _index_root(0, 0x10, by_id, unit), "$SII")
    top.append(("$Secure", entry))
    for number in range(12, 16):
        spare = mft[number] = _Record(number, number)
        spare.resident(_SI, struct.pack("<4QIIIIIIQQ", *stamp, 0x06, 0, 0, 0, 0, 0x100, 0, 0))
        spare.resident(_DATA, b"")

    extend, entry = system_record(11, "$Extend", flags=3, folder=True)
    top.append(("$Extend", entry))
    inside = []
    for number, name, roots in ((24, "$Quota", (("$O", 0x11), ("$Q", 0x10))), (25, "$ObjId", (("$O", 0x13),)), (26, "$Reparse", (("$R", 0x13),))):
        record, entry = system_record(number, name, parent=11 | 11 << 48, flags=0xD, sequence=1)
        for title, collation in roots:
            record.resident(_ROOT, _index_root(0, collation, [], unit), title)
        inside.append((name, entry))
    if usn is not None:
        record, entry = system_record(27, "$UsnJrnl", parent=11 | 11 << 48, flags=5, sequence=1)
        if journal:
            runs = space.take(need(len(journal)))
            canvas.write(runs, bytes(journal), fill=True)
            record.stream(_DATA, ([(None, usn_start // unit)] if usn_start else []) + runs, usn_start + len(journal), unit, "$J", sparse=True)
        else:
            record.resident(_DATA, b"", "$J")
        record.resident(_DATA, struct.pack("<QQQQ", 32 << 20, 8 << 20, filetime(created), usn_start), "$Max")
        inside.append(("$UsnJrnl", entry))
    extend.resident(_ROOT, _index_root(_FN, 1, _sorted(inside, upcase), unit), "$I30")

    # Files and directories. $FILE_NAME keeps the times from creation; $STANDARD_INFORMATION and the index copy move on.
    entries: dict[_Node, bytes] = {}
    for node in nodes:
        allocated = sum(run[1] for run in node.runs) * unit
        entries[node] = _index_entry(reference(node), file_name(node, standard(node), allocated or -(-len(node.file.data) // 8) * 8, len(node.file.data)))
    kept: set[_Node] = set()

    def index(record: _Record, node: _Node, extra: list[tuple[str, bytes]]):
        live = _sorted([(child.name, entries[child]) for child in node.children if not child.file.deleted] + extra, upcase)
        gone = [child for child in node.children if child.file.deleted] if not node.file.deleted else []
        if sum(map(len, live)) <= (_RECORD - record.size - 80) and node is not root:
            record.resident(_ROOT, _index_root(_FN, 1, live, unit), "$I30")
            return
        leaves, separators, room = [[]], [], _INDEX - 64 - 16
        for item in live:
            if sum(map(len, leaves[-1])) + len(item) > room:
                separators.append(leaves[-1].pop())
                leaves.append([])
            leaves[-1].append(item)
        step = _INDEX // unit       # index blocks are numbered in clusters
        blocks = b""
        for number, leaf in enumerate(leaves):
            stale = [entries[child] for child in gone if child not in kept] if number == len(leaves) - 1 else []
            block, left = _index_block(number * step, leaf, stale)
            kept.update(child for child in gone if entries[child] in left)
            blocks += block
        runs = space.take(need(len(blocks)))
        canvas.write(runs, blocks)
        linked = [_with_child(item, number * step) for number, item in enumerate(separators)]
        record.resident(_ROOT, _index_root(_FN, 1, linked, unit, child=(len(leaves) - 1) * step), "$I30")
        record.stream(_ALLOCATION, runs, len(blocks), unit, "$I30")
        record.resident(_BITMAP, struct.pack("<Q", (1 << len(leaves)) - 1), "$I30")

    def streams(record: _Record, node: _Node):
        for name, data in node.file.streams.items():
            if name in node.streams:
                record.stream(_DATA, node.streams[name], len(data), unit, name)
            else:
                record.resident(_DATA, data, name)

    def first_times(file: File) -> list[int]:
        times = {**dict.fromkeys(("created", "modified", "changed", "accessed"), file.created), **(file.names or {})}
        return [filetime(times[key]) for key in ("created", "modified", "changed", "accessed")]

    record = mft[5] = _Record(5, 5, flags=3)
    record.resident(_SI, struct.pack("<4QIIIIIIQQ", *standard(root), 0x06, 0, 0, 0, 0, 0x100 + owners.index(root.file.owner or owner), 0, 0))
    dot = struct.pack("<Q4QQQIIBB", 5 | 5 << 48, *first_times(root.file), 0, 0, 0x10000006, 0, 1, 3) + ".".encode("utf-16-le")
    record.resident(_FN, dot, indexed=1)
    streams(record, root)
    index(record, root, top + [(".", _index_entry(5 | 5 << 48, dot))])
    for node in nodes:
        file = node.file
        record = _Record(node.id, node.sequence + bool(file.deleted), flags=(0 if file.deleted else 1) | (2 if file.dir else 0))
        record.resident(_SI, struct.pack("<4QIIIIIIQQ", *standard(node), (0 if file.dir else 0x20) | _flags(file.attributes), 0, 0, 0, 0, 0x100 + owners.index(file.owner or owner), 0, positions.get(node, 0)))
        record.resident(_FN, file_name(node, first_times(file), 0, 0), indexed=1)
        if file.dir:            # the index moves out of the record when the streams leave no room for it
            streams(record, node)
            index(record, node, [])
        else:
            if node.resident or not node.runs:
                record.resident(_DATA, file.data)
            else:
                record.stream(_DATA, node.runs, len(file.data), unit)
            streams(record, node)
        mft[node.id] = record

    placed = canvas.scatter(space, stray)
    packed = b"".join(mft[number].pack() if number in mft else _Record(number, number if 16 <= number < 24 else 1, flags=0, links=0).pack() for number in range(records))
    canvas.write(system["$MFT"], packed)
    canvas.write(system["$MFTMirr"], packed[:4 * _RECORD])
    canvas.write(system["$MFTBitmap"], _bits({number for number, record in mft.items() if record.flags & 1}, -(-records // 64) * 64))
    used = space.used()
    canvas.write(system["$Bitmap"], _bits(used | set(range(count, -(-count // 64) * 64)), -(-count // 64) * 64))
    code = lambda length: length // unit if length >= unit else 256 - (length.bit_length() - 1)  # noqa: E731
    boot = struct.pack("<3s8sHB7xBxxHHIIIQQQB3xB3xQI", b"\xEB\x52\x90", b"NTFS    ", SECTOR, unit // SECTOR, 0xF8, 63, 255, 0, 0, 0x00800080, total, system["$MFT"][0][0], system["$MFTMirr"][0][0], code(_RECORD), code(_INDEX), serial, 0).ljust(510, b"\0") + b"\x55\xAA"
    canvas.write(system["$Boot"], boot)
    canvas.image[total * SECTOR:] = boot

    def stream_entry(node: _Node, title: str, shown: str, ident: str) -> dict:
        data = node.file.streams[title]
        return dict(path=f"{_path(node) or '/'}:{title}", shown=shown, id=ident, deleted=bool(node.file.deleted), dir=False, size=len(data), extents=canvas.extents(node.streams.get(title, []), len(data)), resident=title not in node.streams, sha256=_sha(data))

    listed = []
    name = lambda node: node.name  # noqa: E731
    for node in nodes:
        if node.taken and node not in kept:
            continue            # neither the MFT nor index slack remembers it
        ident = f"{node.id}-{node.sequence + (1 if node.file.deleted and not node.taken else 0)}"
        shown, extents = _shown(node, name), canvas.extents(node.runs, len(node.file.data))
        listed.append(dict(path=_path(node), shown=shown, id=ident, deleted=bool(node.file.deleted), dir=node.file.dir, size=len(node.file.data), extents=extents, resident=node.resident, sha256=_sha(node.file.data)))
        listed += [stream_entry(node, title, f"{shown}:{title}", ident) for title in node.file.streams if not node.taken]
    listed += [stream_entry(root, title, f"/:{title}", "5-5") for title in root.file.streams]
    info = {"serial": f"{serial:016X}", "clusters": count, "freeClusters": count - len(used), "records": records, "mftOffset": canvas.at(system["$MFT"][0][0]), "logFile": "empty: filled with 0xFF, no transactions"}
    return Image(bytes(canvas.image), "ntfs", label, unit, info, listed, placed)


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _path(node: _Node) -> str:
    return "" if node.parent is None else f"{_path(node.parent)}/{node.name}"


def _clusters(runs: list[tuple[int, int]]) -> list[int]:
    return [first + i for first, count in runs for i in range(count)]


def _flags(letters: str) -> int:
    return sum({"r": 1, "h": 2, "s": 4, "a": 32}[letter] for letter in letters if letter != "a")


def _bits(wanted: set[int], count: int) -> bytes:
    out = bytearray(-(-count // 8))
    for number in wanted:
        out[number // 8] |= 1 << number % 8
    return bytes(out)


def _index_entry(reference: int, key: bytes) -> bytes:
    body = _pad8(struct.pack("<QHHHH", reference, 0, len(key), 0, 0) + key)
    return body[:8] + struct.pack("<H", len(body)) + body[10:]


def _with_child(entry: bytes, vcn: int) -> bytes:
    return entry[:8] + struct.pack("<HHH", len(entry) + 8, struct.unpack_from("<H", entry, 10)[0], 1) + entry[14:] + struct.pack("<Q", vcn)


def _sorted(entries: list[tuple[str, bytes]], upcase: list[int]) -> list[bytes]:
    return [entry for _, _, entry in sorted(([upcase[unit] for unit in _units(name)], _units(name), entry) for name, entry in entries)]


def _event_node(root: _Node, nodes: list[_Node], event: dict) -> _Node | None:
    if event.get("entry") and event.get("parent"):
        return None
    found = [node for node in nodes if _path(node) == event["path"]]
    if not found:
        raise ValueError(f"USN entry for {event['path']}: no such file; give entry and parent as (record, sequence)")
    return next((node for node in reversed(found) if not node.file.deleted or node.file.deleted is True or event["time"] <= node.file.deleted), found[-1])


def zone_identifier(host: str = "", referrer: str = "", zone: int = 3) -> bytes:
    """Content of a Zone.Identifier stream, the "mark of the web" browsers add to downloads."""
    return "\r\n".join(["[ZoneTransfer]", f"ZoneId={zone}", *([f"ReferrerUrl={referrer}"] if referrer else []), *([f"HostUrl={host}"] if host else []), ""]).encode()


# -- FAT12 and FAT16 ---------------------------------------------------------------------------------------------------

_DOS_SIGNS = "!#$%&'()-@^_`{}~"


def _plain(name: str) -> tuple[bytes, int] | None:
    """The name as a bare 8.3 entry: 11 bytes and the lower-case flags of Windows NT. None when it needs a long name."""
    stem, dot, extension = name.partition(".")
    if not 0 < len(stem) <= 8 or len(extension) > 3 or (dot and not extension) or not all(c.isascii() and (c.isalnum() or c in _DOS_SIGNS) for c in stem + extension):
        return None
    flags = 0
    for part, bit in ((stem, 0x08), (extension, 0x10)):
        if part != part.upper():
            if part != part.lower():
                return None
            flags |= bit
    return stem.upper().ljust(8).encode() + extension.upper().ljust(3).encode(), flags


def _alias(name: str, taken: set[bytes]) -> bytes:
    """The generated 8.3 alias of a long name: PLANFO~1.DOC. A name that is long only because of mixed case keeps its letters."""
    upper = _plain(name.upper()) if name.isascii() else None
    if upper and upper[0] not in taken:
        return upper[0]
    clean = lambda part: "".join(c.upper() if c.isascii() and (c.isalnum() or c in _DOS_SIGNS) else "_" for c in part if c not in " .")  # noqa: E731
    stem, dot, extension = name.lstrip(".").rpartition(".")
    stem, extension = (clean(stem), clean(extension)) if dot else (clean(extension), "")
    for number in range(1, 1000):
        suffix = f"~{number}"
        short = (stem[:min(6, 8 - len(suffix))] + suffix).ljust(8).encode() + extension[:3].ljust(3).encode()
        if short not in taken:
            return short
    raise ValueError(f"too many names like {name}")


def _long_slots(name: str, short: bytes) -> list[bytes]:
    """Long-name slots in disk order: last part first, 13 UTF-16 units each, tied to the 8.3 entry by a checksum of its name."""
    units, checksum = _units(name), 0
    for byte in short:
        checksum = ((checksum & 1) << 7) + (checksum >> 1) + byte & 0xFF
    if len(units) % 13:
        units = units + [0] + [0xFFFF] * (12 - len(units) % 13)
    slots, last = [], len(units) // 13
    for number in range(last, 0, -1):
        part = struct.pack("<13H", *units[number * 13 - 13:number * 13])
        slots.append(bytes([number | (0x40 if number == last else 0)]) + part[:10] + bytes([0x0F, 0, checksum]) + part[10:22] + b"\0\0" + part[22:])
    return slots


def fat(files: list[File | dict], *, size: int, created: dt.datetime, tz: dt.tzinfo, label: str = "", serial: int = 0x3C5A17E2, cluster: int = 2048, bits: int | None = None, root_entries: int = 512, media: int = 0xF8,
        oem: str = "MSDOS5.0", stray=()) -> Image:
    """A FAT12 or FAT16 volume. ``tz`` is the local zone of the device that wrote it; the volume itself does not record it.

    The cluster count decides the type: below 4085 clusters it is FAT12, up to 65524 FAT16. ``bits`` only asserts the result, so
    FAT16 needs small clusters in a small image, for example ``size=4 << 20, cluster=512``. FAT32 is not written.

    Names follow Windows: ``readme.txt`` is a bare 8.3 entry with lower-case flags, anything else gets a long name and an alias.
    A deleted file keeps its entry except the first byte (0xE5), and its FAT chain is cleared. With ``reuse`` the new entry starts
    at the first slot of the deleted one; when it needs fewer slots, the rest of the old entry survives, as on a real device."""
    root, nodes = _tree(files, created, fat=True)
    unit, total, root_sectors = cluster, size // SECTOR, root_entries * 32 // SECTOR
    per_fat = 1
    while True:
        count = (total - 1 - 2 * per_fat - root_sectors) // (unit // SECTOR)
        width = 12 if count < 4085 else 16
        wanted = -(-((count + 2) * width // 8 + 1) // SECTOR)
        if wanted <= per_fat:
            break
        per_fat = wanted
    if count > 65524 or count < 1 or bits not in (None, width):
        raise ValueError(f"{size} bytes in clusters of {unit} give {count} clusters, which is {'FAT32' if count > 65524 else f'FAT{width}'}; change size or cluster")
    root_start = 1 + 2 * per_fat
    base = (root_start + root_sectors) * SECTOR - 2 * unit
    canvas, space = _Canvas(size, unit, base), _Space(2, count + 2)

    # Slots first: how many each directory needs decides how many clusters it gets.
    for node in [root, *nodes]:
        node.slots, taken = [], set()
        for child in node.children:
            plain = _plain(child.name)
            child.short, child.lower = plain if plain and not child.file.short else (_plain(child.file.short)[0] if child.file.short else _alias(child.name, taken), 0)
            taken.add(child.short)
            child.long = [] if plain and not child.file.short else _long_slots(child.name, child.short)
            need = len(child.long) + 1
            if child.reuse:
                if child.reuse.parent is not node or need > len(child.reuse.long) + 1:
                    raise ValueError(f"{child.file.path} needs {need} slots of its own directory; the deleted entry does not offer them")
                child.slot = child.reuse.slot - len(child.reuse.long) + need - 1
            else:
                child.slot = len(node.slots) + need - 1
                node.slots += [None] * need
            for index in range(need):
                node.slots[child.slot - need + 1 + index] = child
    if len(root.slots) + bool(label) > root_entries:
        raise ValueError("the root directory is full")

    def entry(short: bytes, attributes: int, file: File, first: int, length: int = 0, lower: int = 0) -> bytes:
        day, clock, tenths = dos(file.created, tz)
        changed_day, changed_clock, _ = dos(file.modified, tz)
        return struct.pack("<11sBBBHHHHHHHI", short, attributes, lower, tenths, clock, day, dos(file.accessed, tz)[0], 0, changed_clock, changed_day, first, length)

    # Clusters are taken in list order; directory content is built after that, because entries point to them. Writing keeps the
    # list order too, so a file written over a deleted one replaces its bytes.
    for node in nodes:
        length = max((len(node.slots) + 2) * 32, 1) if node.file.dir else len(node.file.data)
        node.runs = space.take(-(-length // unit), node) if length else []
    first = lambda node: node.runs[0][0] if node.runs else 0  # noqa: E731

    def directory(node: _Node) -> bytes:
        raw = []
        for index, child in enumerate(node.slots):
            place = index - (child.slot - len(child.long))
            attributes = (0x10 if child.file.dir else 0x20) | _flags(child.file.attributes)
            slot = child.long[place] if place < len(child.long) else entry(child.short, attributes, child.file, first(child), 0 if child.file.dir else len(child.file.data), child.lower)
            raw.append(b"\xE5" + slot[1:] if child.file.deleted else slot)
        return b"".join(raw)

    for node in nodes:
        if node.file.dir:
            own = entry(b".".ljust(11), 0x10, node.file, first(node)) + entry(b"..".ljust(11), 0x10, node.file, first(node.parent))
            canvas.write(node.runs, own + directory(node), fill=True)
        else:
            canvas.write(node.runs, node.file.data, node.file.slack)
    label_entry = struct.pack("<11sB10xHHHI", label.upper().encode("ascii").ljust(11), 0x08, *reversed(dos(created, tz)[:2]), 0, 0) if label else b""
    content = label_entry + directory(root)
    canvas.image[root_start * SECTOR:root_start * SECTOR + len(content)] = content

    table = [0] * (count + 2)
    table[0], table[1] = (0xF00 if width == 12 else 0xFF00) | media, (1 << width) - 1
    for node in nodes:
        if not node.file.deleted:
            for here, following in zip(node.clusters, [*node.clusters[1:], (1 << width) - 1]):
                table[here] = following
    if width == 16:
        packed = struct.pack(f"<{len(table)}H", *table)
    else:
        packed = b"".join((low | high << 12).to_bytes(3, "little") for low, high in zip(table[::2], [*table[1::2], 0]))
    for copy in range(2):
        at = (1 + copy * per_fat) * SECTOR
        canvas.image[at:at + len(packed)] = packed
    placed = canvas.scatter(space, stray)
    boot = struct.pack("<3s8sHBHBHHBHHHIIBBBI11s8s", b"\xEB\x3C\x90", oem.encode("ascii").ljust(8), SECTOR, unit // SECTOR, 1, 2, root_entries, total if total < 65536 else 0, media, per_fat, 63, 255, 0,
                       0 if total < 65536 else total, 0x80 if media == 0xF8 else 0, 0, 0x29, serial, (label.upper() or "NO NAME").encode("ascii").ljust(11), f"FAT{width}".encode().ljust(8))
    canvas.image[:SECTOR] = boot.ljust(510, b"\0") + b"\x55\xAA"

    def address(node: _Node) -> int:
        """Sleuth Kit's metadata address: 16 slots per sector, counted from the root directory, starting at 3."""
        if node.parent is root:
            return node.slot + bool(label) + 3
        index = node.slot + 2
        at = canvas.at(node.parent.clusters[index * 32 // unit]) + index * 32 % unit
        return (at - root_start * SECTOR) // 32 + 3

    def shown(node: _Node) -> str:
        """A deleted entry without its long name has lost the first character; part of a long name may be overwritten."""
        if not node.file.deleted:
            return node.name
        kept = sum(1 for index in range(node.slot - len(node.long), node.slot) if node.parent.slots[index] is node)
        if kept:
            return node.name if kept == len(node.long) else _units_text(_units(node.name)[:13 * kept])
        stem, extension = node.short[:8].decode().rstrip(), node.short[8:].decode().rstrip()
        stem, extension = stem.lower() if node.lower & 8 else stem, extension.lower() if node.lower & 16 else extension
        return "_" + stem[1:] + ("." + extension if extension else "")

    listed = []
    for node in nodes:
        node.taken = node.parent.slots[node.slot] is not node
    for node in nodes:
        home = node.parent
        while home is not root and all(space.owner[c] is home for c in home.clusters):
            home = home.parent
        if node.taken or home is not root:
            continue        # the slot, or the cluster of a directory above it, has been overwritten
        listed.append(dict(path=_path(node), shown=_shown(node, shown), id=str(address(node)), deleted=bool(node.file.deleted), dir=node.file.dir, size=0 if node.file.dir else len(node.file.data), extents=canvas.extents(node.runs, None if node.file.dir else len(node.file.data)), resident=False, sha256=_sha(node.file.data)))
    info = {"bits": width, "clusters": count, "freeClusters": count - len(space.used()), "serial": f"{serial >> 16:04X}-{serial & 0xFFFF:04X}", "fatOffset": SECTOR, "rootOffset": root_start * SECTOR, "dataOffset": canvas.at(2)}
    return Image(bytes(canvas.image), "fat", label, unit, info, listed, placed)


def _units_text(units: list[int]) -> str:
    return struct.pack(f"<{len(units)}H", *units).decode("utf-16-le", "replace")


# -- ext4 --------------------------------------------------------------------------------------------------------------

_INODE = 256
_DIR, _REG, _LNK = 0x4000, 0x8000, 0xA000


def _stamp(moment: dt.datetime) -> tuple[int, int]:
    """Seconds, and the extra field that holds nanoseconds and the two epoch bits for years after 2038."""
    seconds, rest = divmod(micros(moment), 1_000_000)
    return seconds & 0xFFFFFFFF, rest * 1000 << 2 | (seconds + 0x80000000 >> 32) & 3


def _dirent(inode: int, name: str, kind: int) -> bytes:
    raw = name.encode()
    return struct.pack("<IHBB", inode, 0, len(raw), kind) + raw + bytes(-len(raw) % 4)


def _cut(runs: list[tuple[int, int]], blocks: int) -> list[tuple[int, int]]:
    out = []
    for first, count in runs:
        if blocks > 0:
            out.append((first, min(count, blocks)))
        blocks -= count
    return out


def _extent_root(runs: list[tuple[int, int]], dead: bool = False) -> bytes:
    """The 60 bytes of an inode that hold its extents. A deletion zeroes length and position of each and sets the count to 0."""
    out, logical = struct.pack("<HHHHI", 0xF30A, 0 if dead else len(runs), 4, 0, 0), 0
    for first, count in runs:
        out += struct.pack("<IHHI", logical, 0 if dead else count, 0, 0 if dead else first)
        logical += count
    return out.ljust(60, b"\0")


def _journal(unit: int, length: int, transactions: list[tuple[dt.datetime, dict[int, bytes]]]) -> bytes:
    """A clean jbd2 journal: everything in it has been written to its place already, so nothing is replayed, but the copies are
    still there. Each transaction is a descriptor block, the logged blocks and a commit block with its time. Big-endian. Blocks
    that did not change since the last transaction are left out, and so are the oldest transactions when there is no room."""
    header = lambda kind, number: struct.pack(">III", 0xC03B3998, kind, number)  # noqa: E731
    logged, latest, last = [], {}, 1
    for moment, blocks in transactions:
        new = {number: raw for number, raw in blocks.items() if latest.get(number) != raw}
        latest.update(new)
        if not new:
            continue
        last += 1
        tags = b""
        for index, number in enumerate(new):
            tags += struct.pack(">IHH", number, 0, (2 if index else 0) | (8 if index == len(new) - 1 else 0)) + (b"" if index else bytes(16))
        if 12 + len(tags) > unit:
            raise ValueError("too many blocks in one transaction")
        whole, rest = divmod(micros(moment), 1_000_000)
        commit = header(2, last) + struct.pack(">BBH32xQI", 0, 0, 0, whole, rest * 1000)
        logged.append([(header(1, last) + tags).ljust(unit, b"\0"), *new.values(), commit.ljust(unit, b"\0")])
    while sum(map(len, logged)) > length - 1:
        logged.pop(0)
    top = header(4, 0) + struct.pack(">IIIIII", unit, length, 1, last + 1, 0, 0) + bytes(28) + struct.pack(">I", 1)
    return b"".join([top.ljust(unit, b"\0"), *(raw for blocks in logged for raw in blocks)]).ljust(length * unit, b"\0")


def ext4(files: list[File | dict], *, size: int, created: dt.datetime, label: str = "", uuid: str = "6f1d2c84-5b7a-4e39-9c02-7a51d3e8b640", block: int = 1024, inodes: int = 128, journal: bool = False, wipe_names: bool = False,
         mounted_at: str = "/", written: dt.datetime | None = None, stray=()) -> Image:
    """An ext4 volume with one block group, so at most 8 MB with 1 KB blocks and 128 MB with 4 KB blocks.

    Deleting works as in the kernel: the inode keeps mode, owner, access and creation time, gets a deletion time, and loses its
    size and its extents. The content stays in free blocks but no metadata points there any more, so it has to be carved, or
    found through an older copy of the inode: ``journal`` adds a jbd2 journal (1024 blocks) with the inode and directory blocks as
    they were after each creation, change and deletion. The journal is clean, there is nothing to replay; a real one also holds
    bitmaps and group descriptors.

    A deleted name stays in the slack of the entry before it. Kernels since 5.13 erase it: ``wipe_names``. Without the name, and
    for everything below a deleted directory, only the inode is left.

    Feature set: ext_attr, filetype, extents, sparse_super, large_file, extra_isize, and has_journal on request. Left out:
    64bit, metadata_csum, flex_bg, dir_index, extended attributes. A file has at most four extents."""
    root, nodes = _tree(files, created)
    for node in nodes:
        if node.file.deleted is True:
            raise ValueError(f"{node.file.path}: ext4 stores the deletion time, so deleted needs a datetime")
    unit, total, start = block, size // block, 1 if block == 1024 else 0
    if total - start > 8 * unit or inodes > 8 * unit or inodes % (unit // _INODE):
        raise ValueError(f"one block group holds at most {8 * unit} blocks; inodes come in multiples of {unit // _INODE}")
    canvas, table = _Canvas(size, unit), start + 4
    space = _Space(table + inodes * _INODE // unit, total)
    space.owner.update(dict.fromkeys(range(start, space.next)))

    lost = _Node(File("/lost+found", dir=True, created=created, modified=created, accessed=created, changed=created, mode=0o700), root, "lost+found")
    root.children.insert(0, lost)
    root.id, lost.id, following = 2, 11, 12
    for node in nodes:
        node.id, following = (node.reuse.id, following) if node.reuse else (following, following + 1)
    if following > inodes + 1:
        raise ValueError(f"{following - 1} inodes needed; raise inodes")

    def kind(node: _Node) -> int:
        return _DIR if node.file.dir else _LNK if node.file.link else _REG

    def content(node: _Node) -> bytes:
        return node.file.link.encode() if node.file.link else node.file.data

    def gone(node: _Node, moment: dt.datetime | None) -> bool:
        return bool(node.file.deleted) and (moment is None or node.file.deleted <= moment)

    def directory(node: _Node, moment: dt.datetime | None = None) -> list[bytes]:
        """Blocks of a directory at a moment (None: at the end). A removed entry is swallowed by the length of the one before."""
        blocks, current, used = [], [], 0
        entries = [(node, _dirent(node.id, ".", 2)), (node, _dirent((node.parent or node).id, "..", 2))]
        entries += [(child, _dirent(child.id, child.name, {_DIR: 2, _LNK: 7, _REG: 1}[kind(child)])) for child in node.children if moment is None or child.file.created <= moment]
        for child, raw in entries:
            if used + len(raw) > unit:
                blocks.append(current)
                current, used = [], 0
            current.append([used, raw, child is not node and gone(child, moment)])
            used += len(raw)
        out = []
        for entries in [*blocks, current]:
            image, keeper = bytearray(unit), None
            for index, (at, raw, removed) in enumerate(entries):
                end = entries[index + 1][0] if index + 1 < len(entries) else unit
                if removed and wipe_names:
                    raw = bytes(len(raw))
                image[at:at + len(raw)] = raw
                struct.pack_into("<H", image, at + 4, end - at if not (removed and wipe_names and keeper is not None) else 0)
                if removed and keeper is not None:
                    struct.pack_into("<H", image, keeper + 4, end - keeper)
                elif removed:
                    struct.pack_into("<I", image, at, 0)        # the first entry of a block has none before it: its inode is cleared
                    keeper = at
                else:
                    keeper = at
            out.append(bytes(image))
        return out

    # Blocks in list order; a directory gets what it needs in the end.
    for node in [root, lost, *nodes]:
        length = len(directory(node)) * unit if node.file.dir else len(content(node))
        inline = kind(node) == _LNK and length < 60
        node.runs = [] if inline or not length else space.take(-(-length // unit), node)
        if len(node.runs) > 4:
            raise ValueError(f"{node.file.path} has {len(node.runs)} extents; at most 4 fit into the inode")
        if not node.file.dir:
            canvas.write(node.runs, content(node), node.file.slack)

    def inode(node: _Node, moment: dt.datetime | None = None) -> bytes:
        file, dead, raw = node.file, gone(node, moment), content(node)
        live = [child for child in node.children if child.file.dir and not gone(child, moment) and (moment is None or child.file.created <= moment)]
        blocks = len(directory(node, moment)) if file.dir else -(-len(raw) // unit)
        length = 0 if dead else blocks * unit if file.dir else len(raw)
        known = {key: getattr(file, key) for key in ("accessed", "changed", "modified", "created")}
        if moment is not None:      # what had not happened yet cannot be in an older copy
            last = _touched(node, moment) if file.dir else file.created
            known = {key: time if time <= moment else last for key, time in known.items()}
        if dead:
            known["changed"] = file.deleted
            known["modified"] = file.deleted if node.runs else known["modified"]
        times = {key: _stamp(time) for key, time in known.items()}
        mode = kind(node) | (file.mode if file.mode is not None else 0o755 if file.dir else 0o777 if file.link else 0o644)
        if kind(node) == _LNK and not node.runs:
            place, flags = (b"" if dead else raw).ljust(60, b"\0"), 0
        else:
            place, flags = _extent_root(_cut(node.runs, blocks), dead), 0x80000
        links = 0 if dead else 2 + len(live) if file.dir else 1
        sectors = 0 if dead or not node.runs else blocks * unit // SECTOR
        head = struct.pack("<HHIIIIIHHIII", mode, file.uid & 0xFFFF, length, times["accessed"][0], times["changed"][0], times["modified"][0], unix(file.deleted) if dead else 0, file.gid & 0xFFFF, links, sectors, flags, 0)
        generation = zlib.crc32(f"{uuid}/{node.id}/{file.path}".encode())
        tail = struct.pack("<IIIIHHHHHH", generation, 0, 0, 0, 0, 0, file.uid >> 16, file.gid >> 16, 0, 0)
        extra = struct.pack("<HHIIIIIII", 32, 0, times["changed"][1], times["modified"][1], times["accessed"][1], times["created"][0], times["created"][1], 0, 0)
        return (head + place + tail + extra).ljust(_INODE, b"\0")

    everyone = [root, lost, *nodes]
    for node in everyone:
        if node.file.dir:
            for index, raw in enumerate(directory(node)):
                at = canvas.at(node.clusters[index])
                if space.owner[node.clusters[index]] is node:
                    canvas.image[at:at + unit] = raw

    def inode_block(number: int, moment: dt.datetime | None = None) -> bytes:
        """A block of the inode table at a moment. A reused inode shows the file that had it then."""
        raw, first = bytearray(unit), (number - table) * unit // _INODE + 1
        for node in everyone:
            if first <= node.id < first + unit // _INODE and (moment is None or node.file.created <= moment):
                raw[(node.id - first) * _INODE:(node.id - first + 1) * _INODE] = inode(node, moment)
        if journal and first <= 8 < first + unit // _INODE:
            seconds, extra = _stamp(created)
            head = struct.pack("<HHIIIIIHHIII", _REG | 0o600, 0, 1024 * unit, seconds, seconds, seconds, 0, 0, 1, 1024 * unit // SECTOR, 0x80000, 0) + journal_place + bytes(28)
            raw[(8 - first) * _INODE:(9 - first) * _INODE] = (head + struct.pack("<HHIIIIIII", 32, 0, extra, extra, extra, seconds, extra, 0, 0)).ljust(_INODE, b"\0")
        return bytes(raw)

    journal_runs = space.take(1024) if journal else []
    space.owner.update(dict.fromkeys(_clusters(journal_runs)))
    journal_place = _extent_root(journal_runs)
    for number in range(table, table + inodes * _INODE // unit):
        canvas.image[canvas.at(number):canvas.at(number + 1)] = inode_block(number)
    if journal:
        def changed(moment: dt.datetime) -> dict[int, bytes]:
            """Blocks that an event at this moment wrote: inodes and directory blocks of the files and of their directories."""
            near = {item for node in nodes if moment in (node.file.created, node.file.modified, node.file.changed, node.file.deleted) for item in (node, node.parent)}
            blocks = {table + (node.id - 1) * _INODE // unit for node in near}
            return {number: inode_block(number, moment) for number in sorted(blocks)} | {node.clusters[index]: raw for node in everyone if node in near and node.file.dir and not gone(node, moment) for index, raw in enumerate(directory(node, moment))}

        moments = sorted({moment for node in nodes for moment in (node.file.created, node.file.modified, node.file.changed, node.file.deleted) if moment and moment >= created})
        canvas.write(journal_runs, _journal(unit, 1024, [(moment, changed(moment)) for moment in moments]))
    placed = canvas.scatter(space, stray)

    used = {number for number in space.used() if number >= start}
    taken = {*range(1, 12), *(node.id for node in nodes if not node.file.deleted)}
    folders = sum(1 for node in everyone if node.file.dir and not node.file.deleted)
    free_blocks, free_inodes = total - start - len(used), inodes - len(taken)
    canvas.image[canvas.at(start + 2):canvas.at(start + 3)] = _bits({number - start for number in used} | set(range(total - start, 8 * unit)), 8 * unit)
    canvas.image[canvas.at(start + 3):canvas.at(start + 4)] = _bits({number - 1 for number in taken} | set(range(inodes, 8 * unit)), 8 * unit)
    canvas.image[canvas.at(start + 1):canvas.at(start + 1) + 32] = struct.pack("<IIIHHHHIHHHH", start + 2, start + 3, table, free_blocks, free_inodes, folders, 0, 0, 0, 0, 0, 0)
    last = max([written or created, *(moment for node in nodes for moment in (node.file.created, node.file.modified, node.file.deleted) if moment and not written)])
    shift = unit.bit_length() - 11
    super_block = struct.pack("<13I6H4I2H", inodes, total, total // 20, free_blocks, free_inodes, start, shift, shift, 8 * unit, 8 * unit, inodes, unix(created), unix(last), 1, 0xFFFF, 0xEF53, 1, 1, 0, unix(created), 0, 0, 1, 0, 0)
    super_block += struct.pack("<IHHIII16s16s64sI", 11, _INODE, 0, 0x8 | (0x4 if journal else 0), 0x42, 0x43, uuids.UUID(uuid).bytes, label.encode()[:16], mounted_at.encode(), 0)
    super_block += struct.pack("<BBH16sIII4IBBHIII", 0, 0, 0, bytes(16), 8 if journal else 0, 0, 0, *struct.unpack("<4I", uuids.uuid5(uuids.UUID(uuid), "hash").bytes), 1, 1 if journal else 0, 0, 0xC, 0, unix(created))
    super_block += journal_place + struct.pack("<II", 0, 1024 * unit) if journal else bytes(68)
    super_block += struct.pack("<IIIHHI", 0, 0, 0, 32, 32, 1)
    canvas.image[1024:1024 + len(super_block)] = super_block

    listed = []
    for node in nodes:
        dead, lone = bool(node.file.deleted), False
        above = node.parent
        while above is not None and not lone:
            lone, above = bool(above.file.deleted), above.parent
        lone = dead and (lone or wipe_names)
        if lone and any(other.reuse is node for other in nodes):
            continue        # neither a name nor an inode is left
        listed.append(dict(path=_path(node), shown=f"/$OrphanFiles/OrphanFile-{node.id}" if lone else _path(node), id=str(node.id), deleted=dead, dir=node.file.dir, size=0 if dead else len(directory(node)) * unit if node.file.dir else len(content(node)), extents=canvas.extents(node.runs, None if node.file.dir else len(content(node))), resident=False, sha256=_sha(b"" if node.file.dir else content(node))))
    info = {"blocks": total, "freeBlocks": free_blocks, "inodes": inodes, "freeInodes": free_inodes, "uuid": uuid, "inodeTable": canvas.at(table), "journal": canvas.at(journal_runs[0][0]) if journal else None}
    return Image(bytes(canvas.image), "ext4", label, unit, info, listed, placed)


# -- Partition tables --------------------------------------------------------------------------------------------------

MBR_TYPES = {"fat12": 0x01, "fat16-small": 0x04, "extended": 0x05, "fat16": 0x06, "ntfs": 0x07, "fat16-lba": 0x0E, "extended-lba": 0x0F, "swap": 0x82, "linux": 0x83, "lvm": 0x8E, "efi": 0xEF}
GPT_TYPES = {
    "basic-data": "EBD0A0A2-B9E5-4433-87C0-68B6B72699C7", "efi": "C12A7328-F81F-11D2-BA4B-00A0C93EC93B", "reserved": "E3C9E316-0B5C-4DB8-817D-F92DF00215AE", "recovery": "DE94BBA4-06D1-4D40-A16A-BFD50179D6AC",
    "linux": "0FC63DAF-8483-4772-8E79-3D69D8477DE4", "swap": "0657FD6D-A4AB-43C4-84E5-0933C84B4F4F", "lvm": "E6D6D379-F507-44C2-A23C-238F2A3DF928",
}


@dataclass
class Part:
    """A partition: a volume from this module or raw bytes, and how the table describes it."""
    volume: Image | bytes
    kind: str | int | None = None       # a key of MBR_TYPES or GPT_TYPES, a type byte, a type GUID; default: fits the volume
    name: str = ""                      # GPT only
    start: int | None = None            # first sector; default: the next aligned one
    size: int | None = None             # bytes, when the partition is larger than its volume (volume slack)
    before: bytes = b""                 # left in the unpartitioned space in front of it
    logical: bool = False               # MBR: a logical partition inside the extended one
    active: bool = False                # MBR: boot flag
    guid: str | None = None             # GPT: id of this partition; default: derived from the disk id
    attributes: int = 0                 # GPT: attribute bits, for example 1 << 62 (hidden) or 1 << 60 (read-only)


def _part_kind(part: Part, names: dict) -> str | int:
    if part.kind is not None:
        return names.get(part.kind, part.kind)
    kind = part.volume.type if isinstance(part.volume, Image) else None
    if names is GPT_TYPES:
        return names["linux" if kind == "ext4" else "basic-data"]
    if kind == "fat":
        return names["fat12" if part.volume.info["bits"] == 12 else "fat16-small" if len(part.volume.data) < 32 << 20 else "fat16"]
    return names["linux" if kind == "ext4" else "ntfs"]


class _Disk:
    """Places partitions on a disk, front to back, and remembers what is where."""

    def __init__(self, size: int, first: int, end: int, align: int):
        if size % SECTOR:
            raise ValueError("a disk is made of whole sectors")
        self.image, self.next, self.end, self.align = bytearray(size), first, end, align
        self.files: list[dict] = []
        self.stray: list[tuple[int, int]] = []

    def put(self, sector: int, data: bytes):
        self.image[sector * SECTOR:sector * SECTOR + len(data)] = data

    def leave(self, data: bytes):
        """Content of unpartitioned space, from its first sector on."""
        if data:
            self.stray.append((self.next * SECTOR, len(data)))
            self.put(self.next, data)
            self.next += -(-len(data) // SECTOR)
            if self.next > self.end:
                raise ValueError("the unpartitioned data does not fit on the disk")

    def place(self, part: Part, number: int, kind) -> tuple[int, int]:
        """Returns first sector and length in sectors."""
        self.leave(part.before)
        start = part.start if part.start is not None else -(-self.next // self.align) * self.align
        data = bytearray(part.volume.data if isinstance(part.volume, Image) else part.volume)
        length = -(-max(part.size or 0, len(data)) // SECTOR)
        if start < self.next or start + length > self.end:
            raise ValueError(f"partition {number} (sectors {start} to {start + length - 1}) does not fit; free are {self.next} to {self.end - 1}")
        if isinstance(part.volume, Image) and part.volume.type in ("ntfs", "fat"):
            # Both store how many sectors precede the volume. NTFS keeps a second boot sector at its end.
            for at in (0, len(data) - SECTOR) if part.volume.type == "ntfs" else (0,):
                struct.pack_into("<I", data, at + 28, start)
        self.put(start, data)
        self.next = start + length
        whole = _sha(bytes(self.image[start * SECTOR:(start + length) * SECTOR]))
        self.files.append(dict(path=f"/p{number}", shown=f"/p{number}", id=str(number), deleted=False, dir=False, size=length * SECTOR, extents=[[start * SECTOR, length * SECTOR]], sha256=whole, start=start, kind=kind))
        return start, length


def _mbr_entry(kind: int, start: int, length: int, active: bool = False, base: int = 0) -> bytes:
    """``base`` is what the stored start counts from; cylinder, head and sector always count from the start of the disk."""
    def chs(sector: int) -> bytes:
        cylinder, head, place = sector // (255 * 63), sector // 63 % 255, sector % 63 + 1
        return bytes([head, place | cylinder >> 8 << 6, cylinder & 0xFF]) if cylinder < 1024 else b"\xFE\xFF\xFF"
    return bytes([0x80 if active else 0]) + chs(start) + bytes([kind]) + chs(start + length - 1) + struct.pack("<II", start - base, length)


def mbr(volumes: list[Part | Image], *, disk_size: int, signature: int = 0x5E1D0C47, align: int = 2048, tail: bytes = b"") -> Image:
    """A disk with a master boot record. Up to four primary partitions, or three and an extended one that takes every ``Part`` with
    ``logical=True``; those get the numbers from 5 on. ``tail`` is left in the unpartitioned space behind the last partition."""
    parts = [part if isinstance(part, Part) else Part(part) for part in volumes]
    primary, logical = [part for part in parts if not part.logical], [part for part in parts if part.logical]
    if len(primary) + bool(logical) > 4:
        raise ValueError("an MBR has four entries; use logical partitions")
    if parts != primary + logical:
        raise ValueError("list the logical partitions last")
    disk = _Disk(disk_size, 1, disk_size // SECTOR, align)
    entries = b""
    for number, part in enumerate(primary, 1):
        kind = _part_kind(part, MBR_TYPES)
        entries += _mbr_entry(kind, *disk.place(part, number, kind), part.active)
    if logical:
        base = tables = -(-disk.next // align) * align
        placed = []
        for number, part in enumerate(logical, 5):
            disk.next = tables + 1
            kind = _part_kind(part, MBR_TYPES)
            placed.append((tables, kind, *disk.place(part, number, kind)))
            tables = -(-disk.next // align) * align
        for index, (table, kind, start, length) in enumerate(placed):
            # Each extended boot record describes its partition, relative to itself, and the next record, relative to the first.
            link = b""
            if index + 1 < len(placed):
                following, _, next_start, next_length = placed[index + 1]
                link = _mbr_entry(0x05, following, next_start + next_length - following, base=base)
            disk.put(table, (bytes(446) + _mbr_entry(kind, start, length, base=table) + link).ljust(510, b"\0") + b"\x55\xAA")
        entries += _mbr_entry(0x0F, base, disk.next - base)
    disk.leave(tail)
    disk.put(0, (bytes(440) + struct.pack("<IH", signature, 0) + entries).ljust(510, b"\0") + b"\x55\xAA")
    return Image(bytes(disk.image), "disk", "MBR disk", SECTOR, {"scheme": "MBR", "signature": f"{signature:08X}"}, disk.files, disk.stray)


def gpt(volumes: list[Part | Image], *, disk_size: int, disk_guid: str = "2B0E6D3A-91C4-4F7E-8A55-6C1D9E3F7B20", align: int = 2048, tail: bytes = b"") -> Image:
    """A disk with a GUID partition table: protective MBR, header and 128 entries at the start, and their copy at the end."""
    parts = [part if isinstance(part, Part) else Part(part) for part in volumes]
    last = disk_size // SECTOR - 1
    disk, table = _Disk(disk_size, 34, last - 32, align), b""
    for number, part in enumerate(parts, 1):
        kind = _part_kind(part, GPT_TYPES)
        start, length = disk.place(part, number, kind)
        own = part.guid or str(uuids.uuid5(uuids.UUID(disk_guid), str(number)))
        table += uuids.UUID(kind).bytes_le + uuids.UUID(own).bytes_le + struct.pack("<QQQ", start, start + length - 1, part.attributes) + part.name.encode("utf-16-le")[:72].ljust(72, b"\0")
        disk.files[-1]["name"] = part.name
    disk.leave(tail)
    table = table.ljust(128 * 128, b"\0")

    def header(here: int, other: int, entries: int) -> bytes:
        body = struct.pack("<8sIIIIQQQQ16sQIII", b"EFI PART", 0x10000, 92, 0, 0, here, other, 34, last - 33, uuids.UUID(disk_guid).bytes_le, entries, 128, 128, zlib.crc32(table))
        return body[:16] + struct.pack("<I", zlib.crc32(body)) + body[20:]

    protective = bytes([0, 0, 2, 0, 0xEE, 0xFF, 0xFF, 0xFF]) + struct.pack("<II", 1, min(last, 0xFFFFFFFF))
    disk.put(0, (bytes(446) + protective).ljust(510, b"\0") + b"\x55\xAA")
    disk.put(1, header(1, last, 2))
    disk.put(2, table)
    disk.put(last - 32, table)
    disk.put(last, header(last, 1, last - 32))
    return Image(bytes(disk.image), "disk", "GPT disk", SECTOR, {"scheme": "GPT", "diskGuid": disk_guid.upper()}, disk.files, disk.stray)
