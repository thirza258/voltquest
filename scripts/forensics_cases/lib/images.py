"""Evidence containers and virtual disks: EWF-E01, VMDK and VHDX (disk and snapshot delta) and VMSD snapshot lists.

Each writer takes the raw medium as bytes and returns one complete file. Identifiers that real tools draw at random (GUIDs,
content IDs) are derived from the content, so a build is repeatable. Layouts follow the libewf and libvmdk sources,
VMware's "Virtual Disk Format 5.0" and Microsoft's [MS-VHDX]; crosscheck/images.py has libewf, libvmdk, libvhdi, dissect and
qemu-img read the results.

The compressed chunks of an E01 come from the zlib of the running Python. Another zlib build may pack the same data into other
bytes, so take the hash of the file from the generated file. The media hashes inside do not depend on it.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import struct
import uuid
import zlib
from dataclasses import dataclass

from .clock import UTC, micros, unix

SECTOR = 512
MIB = 1 << 20


def _guid(*parts) -> bytes:
    """A stable version-4 style GUID in Microsoft byte order."""
    digest = hashlib.sha256("\0".join(map(str, parts)).encode()).digest()
    return uuid.UUID(bytes=digest[:16], version=4).bytes_le


def _sectors(raw: bytes) -> int:
    if not raw or len(raw) % SECTOR:
        raise ValueError(f"a medium is a whole number of {SECTOR}-byte sectors, not {len(raw)} bytes")
    return len(raw) // SECTOR


# -- EWF-E01 ------------------------------------------------------------------------------------------------------------------
MEDIA = {"removable": 0, "fixed": 1, "optical": 3, "memory": 16}
LEVELS = {"none": (0, 0), "fast": (1, 1), "best": (2, 9)}


def _section(kind: str, body: bytes, at: int, *, last: bool = False) -> bytes:
    """Section descriptor and body. The last section points at itself and stores size 0, as EnCase and libewf write it."""
    head = struct.pack("<16sQQ40x", kind.encode(), at if last else at + 76 + len(body), 0 if last else 76 + len(body))
    return head + struct.pack("<I", zlib.adler32(head)) + body


def _summed(body: bytes) -> bytes:
    return body + struct.pack("<I", zlib.adler32(body))


def _ewf_headers(fields: dict[str, str], acquired: dt.datetime, system: dt.datetime, tz: dt.tzinfo) -> tuple[bytes, bytes]:
    """``header2`` (UTF-16, Unix times) and ``header`` (one byte per character, local calendar time without a zone)."""
    for value in fields.values():
        if any(char in value for char in "\t\r\n"):
            raise ValueError(f"{value!r} cannot be a header field: the header is a tab-separated table, so a tab or a line break would shift its columns")
    names = "a c n e t md sn av ov m u p dc".split()
    values = {**fields, "m": str(unix(acquired)), "u": str(unix(system)), "p": "", "dc": ""}
    # `srce` and `sub` list logical sources. A disk image has none, but EnCase 5 and later always write the empty tables.
    wide = ("3\nmain\n" + "\t".join(names) + "\n" + "\t".join(values[name] for name in names) + "\n\n"
            "srce\n0\t1\np\tn\tid\tev\ttb\tlo\tpo\tah\tgu\taq\n0\t0\n\t\t\t\t\t-1\t-1\t\t\t\n\n"
            "sub\n0\t1\np\tn\tid\tnu\tco\tgu\n0\t0\n\t\t\t\t1\t\n\n")

    def local(moment: dt.datetime) -> str:
        t = moment.astimezone(tz)
        return f"{t.year} {t.month} {t.day} {t.hour} {t.minute} {t.second}"

    names = "c n a e t av ov m u p".split()
    values = {**fields, "m": local(acquired), "u": local(system), "p": "0"}
    narrow = "1\r\nmain\r\n" + "\t".join(names) + "\r\n" + "\t".join(values[name] for name in names) + "\r\n\r\n"
    return zlib.compress(b"\xff\xfe" + wide.encode("utf-16-le")), zlib.compress(narrow.encode("cp1252", "replace"))


def e01(raw: bytes, *, case_number: str, evidence_number: str, description: str, examiner: str, notes: str = "", acquired: dt.datetime, system_date: dt.datetime | None = None, tz: dt.tzinfo = UTC,
        software: str = "VoltQuest writer", system: str = "", model: str = "", serial: str = "", media: str = "fixed", physical: bool = True, write_blocked: bool = False, sectors_per_chunk: int = 64, compression: str = "fast",
        read_errors: list[tuple[int, int]] | None = None, stored_md5: str | None = None, stored_sha1: str | None = None, damage: dict[int, str] | None = None) -> bytes:
    """A single-segment E01 in the EnCase 6 layout. ``tz`` is the zone of the acquisition computer.

    ``read_errors`` lists (first sector, count) ranges the imager could not read. For integrity labs, ``stored_md5`` and
    ``stored_sha1`` replace the true media hashes, and ``damage`` maps a chunk number to ``"checksum"`` (the data are
    intact, only the stored Adler-32 is wrong) or ``"data"`` (the chunk content itself is broken).
    """
    sectors, size = _sectors(raw), sectors_per_chunk * SECTOR
    flag, level = LEVELS[compression]
    chunks, entries, at = [], [], 76
    for start in range(0, len(raw), size):
        plain = raw[start:start + size]
        packed = zlib.compress(plain, level) if level else plain
        small = len(packed) < len(plain)
        chunk = bytearray(packed if small else _summed(plain))
        how = (damage or {}).get(len(chunks))
        if how == "checksum":
            chunk[-1] ^= 0xFF
        elif how == "data" and small:
            chunk[2] |= 0x07  # DEFLATE block type 3 does not exist, so no reader can unpack this chunk
        elif how == "data":
            chunk[len(plain) // 2] ^= 0xFF
        elif how:
            raise ValueError(f"unknown damage {how!r}")
        entries.append(at | (0x80000000 if small else 0))
        chunks.append(bytes(chunk))
        at += len(chunk)
    if set(damage or {}) - set(range(len(chunks))):
        raise ValueError(f"the image has only {len(chunks)} chunks")
    if len(chunks) > 16375:
        raise ValueError("one offset table holds at most 16375 chunks")

    fields = {"a": description, "c": case_number, "n": evidence_number, "e": examiner, "t": notes, "md": model, "sn": serial, "av": software, "ov": system}
    header2, header = _ewf_headers(fields, acquired, system_date or acquired, tz)
    volume = _summed(struct.pack("<B3x3IQ12xB3x12xB3xI4x16s968x", MEDIA[media], len(chunks), sectors_per_chunk, SECTOR, sectors, 1 | (2 if physical else 0) | (4 if write_blocked else 0), flag, sectors_per_chunk,
                                 _guid("e01", hashlib.sha256(raw).hexdigest(), case_number, evidence_number)))
    out = bytearray(b"EVF\x09\x0d\x0a\xff\x00" + struct.pack("<BHH", 1, 1, 0))

    def add(kind: str, body: bytes, **options):
        out.extend(_section(kind, body, len(out), **options))

    add("header2", header2)
    add("header2", header2)
    add("header", header)
    add("volume", volume)
    base = len(out)
    add("sectors", b"".join(chunks))
    # Offsets count from the start of the sectors section; bit 31 marks a compressed chunk. table2 is a safety copy.
    table = _summed(struct.pack("<I4xQ4x", len(entries), base)) + _summed(struct.pack(f"<{len(entries)}I", *entries))
    add("table", table)
    add("table2", table)
    add("data", volume)
    if read_errors:
        add("error2", _summed(struct.pack("<I512x", len(read_errors))) + _summed(b"".join(struct.pack("<II", *item) for item in read_errors)))
    md5 = bytes.fromhex(stored_md5) if stored_md5 else hashlib.md5(raw).digest()
    sha1 = bytes.fromhex(stored_sha1) if stored_sha1 else hashlib.sha1(raw).digest()
    add("digest", _summed(struct.pack("<16s20s40x", md5, sha1)))
    add("hash", _summed(struct.pack("<16s16x", md5)))
    add("done", b"", last=True)
    return bytes(out)


# -- VMDK ---------------------------------------------------------------------------------------------------------------------
GTES = 512  # entries per grain table
NO_PARENT = 0xFFFFFFFF


def content_id(raw: bytes) -> int:
    """CID for a disk with this content. VMware draws a random one after each session; ffffffff and fffffffe are reserved."""
    value = zlib.crc32(raw)
    return value if value < 0xFFFFFFFE else value - 2


def _descriptor(raw: bytes, *, name: str, cid: int, parent_cid: int, parent_name: str | None, adapter: str, hardware: int) -> bytes:
    sectors, heads, per_track = len(raw) // SECTOR, 16 if adapter == "ide" else 64, 63 if adapter == "ide" else 32
    unique = hashlib.md5(raw).hexdigest()
    lines = ["# Disk DescriptorFile", "version=1", 'encoding="UTF-8"', f"CID={cid:08x}", f"parentCID={parent_cid:08x}", 'isNativeSnapshot="no"', 'createType="monolithicSparse"']
    lines += [f'parentFileNameHint="{parent_name}"'] if parent_name else [""]
    lines += ["# Extent description", f'RW {sectors} SPARSE "{name}"', "", "# The Disk Data Base", "#DDB", ""]
    if not parent_name:
        lines += [f'ddb.adapterType = "{adapter}"', f'ddb.geometry.cylinders = "{max(1, sectors // (heads * per_track))}"', f'ddb.geometry.heads = "{heads}"', f'ddb.geometry.sectors = "{per_track}"']
    lines += [f'ddb.longContentID = "{unique[:24]}{cid:08x}"']
    if not parent_name:
        lines += [f'ddb.uuid = "60 00 C2 9{unique[24]} {" ".join(unique[i:i + 2] for i in range(0, 6, 2))} {unique[6:8]}-{" ".join(unique[i:i + 2] for i in range(8, 24, 2))}"', f'ddb.virtualHWVersion = "{hardware}"']
    text = ("\n".join(lines) + "\n").encode()
    if len(text) > 20 * SECTOR:
        raise ValueError("the descriptor does not fit in its 20 sectors")
    return text.ljust(20 * SECTOR, b"\0")


def _sparse_extent(sectors: int, grain: int, grains: dict[int, bytes | None], descriptor: bytes, zeroed: bool) -> bytes:
    """Header, descriptor, two copies of the grain directory and tables, then the grains. ``None`` is a zeroed grain."""
    count = -(-sectors // grain)
    tables = -(-count // GTES)
    directory = -(-tables * 4 // SECTOR)
    first = 1 + len(descriptor) // SECTOR
    second = first + directory + tables * 4
    overhead = -(-(second + directory + tables * 4) // grain) * grain
    entries, data = [0] * (tables * GTES), []
    for number in sorted(grains):
        if grains[number] is None:
            entries[number] = 1
        else:
            entries[number] = overhead + len(data) * grain
            data.append(grains[number].ljust(grain * SECTOR, b"\0"))
    header = struct.pack("<4sIIQQQQIQQQB4sH433x", b"KDMV", 2 if zeroed else 1, 7 if zeroed else 3, sectors, grain, 1, len(descriptor) // SECTOR, GTES, first, second, overhead, 0, b"\n \r\n", 0)
    packed = struct.pack(f"<{len(entries)}I", *entries)
    copies = b"".join(struct.pack(f"<{tables}I", *(at + directory + i * 4 for i in range(tables))).ljust(directory * SECTOR, b"\0") + packed for at in (first, second))
    return (header + descriptor + copies).ljust(overhead * SECTOR, b"\0") + b"".join(data)


def _grains(raw: bytes, grain: int) -> list[bytes]:
    return [raw[at:at + grain * SECTOR] for at in range(0, len(raw), grain * SECTOR)]


def _check_grain(raw: bytes, grain: int) -> int:
    if grain < 16 or grain & (grain - 1):
        raise ValueError("a grain is a power of two of at least 16 sectors")
    if _sectors(raw) % grain:
        raise ValueError(f"VMware requires a capacity that is a multiple of the grain size ({grain} sectors); pad the medium or use smaller grains")
    return grain


def vmdk_sparse(raw: bytes, *, name: str = "disk.vmdk", cid: int | None = None, grain_sectors: int = 128, adapter: str = "lsilogic", hardware: int = 19) -> bytes:
    """A monolithic sparse disk: descriptor and data in one file, zero grains left out. ``name`` must be the real file name."""
    grain = _check_grain(raw, grain_sectors)
    stored = {number: data for number, data in enumerate(_grains(raw, grain)) if data.strip(b"\0")}
    return _sparse_extent(_sectors(raw), grain, stored, _descriptor(raw, name=name, cid=content_id(raw) if cid is None else cid, parent_cid=NO_PARENT, parent_name=None, adapter=adapter, hardware=hardware), False)


def vmdk_delta(parent_raw: bytes, child_raw: bytes, *, parent_name: str, name: str = "disk-000001.vmdk", cid: int | None = None, parent_cid: int | None = None, grain_sectors: int = 128, zeroed_grains: bool = False) -> bytes:
    """The file a virtual machine writes to after a snapshot: only the grains in which ``child_raw`` differs.

    ``parent_cid`` defaults to the content ID that ``vmdk_sparse`` or an earlier ``vmdk_delta`` gives ``parent_raw``, so a
    chain links up by itself; pass another value for a broken link. A grain that became zero is still stored, because a
    missing grain means "ask the parent". ``zeroed_grains`` marks such grains in the table instead (format version 2). Keep
    it off for evidence that learners open in The Sleuth Kit: libvmdk 20260714 shows sector 1 of the file for these grains.
    """
    grain = _check_grain(child_raw, grain_sectors)
    if len(parent_raw) != len(child_raw):
        raise ValueError("a delta has the size of its parent")
    changed = {number: new for number, (old, new) in enumerate(zip(_grains(parent_raw, grain), _grains(child_raw, grain))) if old != new}
    if zeroed_grains:
        changed = {number: data if data.strip(b"\0") else None for number, data in changed.items()}
    descriptor = _descriptor(child_raw, name=name, cid=content_id(child_raw) if cid is None else cid, parent_cid=content_id(parent_raw) if parent_cid is None else parent_cid, parent_name=parent_name, adapter="lsilogic", hardware=19)
    return _sparse_extent(_sectors(child_raw), grain, changed, descriptor, zeroed_grains)


@dataclass
class Snapshot:
    """One entry of a snapshot list. ``disk`` is the file that was frozen when the snapshot was taken."""

    uid: int
    name: str
    created: dt.datetime
    disk: str
    description: str = ""
    parent: int | None = None
    state_file: str = ""
    memory: bool = False


def vmsd(snapshots: list[Snapshot], *, current: int | None = None, node: str = "scsi0:0") -> bytes:
    """VMware snapshot metadata. The creation time is microseconds since 1970, split into two signed 32-bit halves."""
    def text(value: str) -> str:
        # The dictionary format escapes a quote, a bar and line breaks as |xx.
        return "".join(f"|{ord(char):02X}" if char in '"|\r\n' else char for char in value)

    rows = [(".encoding", "UTF-8"), ("snapshot.lastUID", max((item.uid for item in snapshots), default=0))]
    if snapshots:
        rows.append(("snapshot.current", snapshots[-1].uid if current is None else current))
    for index, item in enumerate(snapshots):
        high, low = divmod(micros(item.created), 1 << 32)
        rows += [(f"snapshot{index}.{key}", value) for key, value in [
            ("uid", item.uid), ("filename", item.state_file or f"{item.disk.rsplit('.', 1)[0]}-Snapshot{item.uid}.vmsn"), *([("parent", item.parent)] if item.parent is not None else []),
            ("displayName", text(item.name)), ("description", text(item.description)), *([("type", 1)] if item.memory else []),
            ("createTimeHigh", high), ("createTimeLow", low - (1 << 32) if low >= 1 << 31 else low), ("numDisks", 1), ("disk0.fileName", item.disk), ("disk0.node", node)]]
    rows.append(("snapshot.numSnapshots", len(snapshots)))
    return "".join(f'{key} = "{value}"\n' for key, value in rows).encode()


# -- VHDX ---------------------------------------------------------------------------------------------------------------------
_BAT = uuid.UUID("2dc27766-f623-4200-9d64-115e9bfd4a08").bytes_le
_METADATA = uuid.UUID("8b7ca206-4790-4b9a-b8fe-575f050f886e").bytes_le
_ITEMS = {name: uuid.UUID(value).bytes_le for name, value in {
    "file parameters": "caa16737-fa36-4d43-b3b6-33f0aa44e76b", "disk size": "2fa54224-cd1b-4876-b211-5dbed83bf4b8", "disk id": "beca12ab-b2e6-4523-93ef-c309e000c746",
    "logical sector": "8141bf1d-a96f-4709-ba47-f233a8faab5f", "physical sector": "cda348c7-445d-4471-9cc9-e9885251c556", "parent locator": "a8d35f2d-b30b-454d-abf7-d3d84834ab0c"}.items()}
_LOCATOR = uuid.UUID("b04aefb7-d19e-4a81-b789-25b8e9445913").bytes_le
_CASTAGNOLI = []
for _n in range(256):
    for _ in range(8):
        _n = (_n >> 1) ^ (0x82F63B78 if _n & 1 else 0)
    _CASTAGNOLI.append(_n)


def crc32c(data: bytes) -> int:
    value = 0xFFFFFFFF
    for byte in data:
        value = _CASTAGNOLI[(value ^ byte) & 255] ^ (value >> 8)
    return value ^ 0xFFFFFFFF


def _signed(block: bytes) -> bytes:
    """Fills the CRC-32C field at offset 4, which counts as zero while the sum is taken."""
    return block[:4] + struct.pack("<I", crc32c(block)) + block[8:]


def _vhdx_file(size: int, blocks: dict[int, bytes], *, block_size: int, flags: int, seed: str, creator: str, sequence: int, physical_sector: int, disk_id: bytes, data_write: bytes, log_guid: bytes = bytes(16),
               bitmaps: dict[int, bytes] | None = None, locator: bytes | None = None) -> bytes:
    """Headers at 64 and 128 KiB, region tables at 192 and 256 KiB, log at 1 MiB, metadata at 2 MiB, block table at 3 MiB.

    ``bitmaps`` holds one bit per sector of the block, lowest bit first, for blocks that are only partly in this file.
    """
    if block_size not in {MIB << shift for shift in range(9)}:
        raise ValueError("the block size is a power of two from 1 MiB to 256 MiB")
    if physical_sector not in (512, 4096):
        raise ValueError("the physical sector size is 512 or 4096 bytes")
    count, ratio, bitmaps = -(-size // block_size), (SECTOR << 23) // block_size, bitmaps or {}
    # A sector-bitmap slot follows every `ratio` blocks. Only a differencing disk uses it, and only there the table ends with one.
    slots = -(-count // ratio) * (ratio + 1) if locator else count + (count - 1) // ratio
    log_at, meta_at, bat_at, bat_length = MIB, 2 * MIB, 3 * MIB, -(-slots * 8 // MIB) * MIB
    table, data = bytearray(bat_length), bytearray()

    def place(slot: int, state: int, body: bytes):
        struct.pack_into("<Q", table, slot * 8, (bat_at + bat_length + len(data)) // MIB << 20 | state)
        data.extend(body)

    for chunk in sorted({number // ratio for number in bitmaps}):
        bits = bytearray(MIB)
        for number in bitmaps:
            if number // ratio == chunk:
                at = number % ratio * (block_size // SECTOR // 8)
                bits[at:at + len(bitmaps[number])] = bitmaps[number]
        place((chunk + 1) * ratio + chunk, 6, bits)
    for number in sorted(blocks):
        place(number + number // ratio, 7 if number in bitmaps else 6, blocks[number].ljust(block_size, b"\0"))

    items = [("file parameters", struct.pack("<II", block_size, flags), 4), ("disk size", struct.pack("<Q", size), 6), ("disk id", disk_id, 6), ("logical sector", struct.pack("<I", SECTOR), 6), ("physical sector", struct.pack("<I", physical_sector), 6)]
    items += [("parent locator", locator, 4)] if locator else []
    index, values = struct.pack("<8s2xH20x", b"metadata", len(items)), b""
    for name, value, kind in items:
        index += _ITEMS[name] + struct.pack("<III4x", 0x10000 + len(values), len(value), kind)
        values += value
    metadata = (index.ljust(0x10000, b"\0") + values).ljust(MIB, b"\0")

    def header(number: int, state: str, write: bytes, log: bytes) -> bytes:
        return _signed(struct.pack("<4s4xQ16s16s16sHHIQ4016x", b"head", number, _guid("file", seed, state), write, log, 0, 1, MIB, log_at))

    regions = _signed((struct.pack("<4s4xI4x", b"regi", 2) + _BAT + struct.pack("<QII", bat_at, bat_length, 1) + _METADATA + struct.pack("<QII", meta_at, MIB, 1)).ljust(0x10000, b"\0"))
    front = bytearray(MIB)
    front[0:520] = b"vhdxfile" + creator.encode("utf-16-le")[:510].ljust(512, b"\0")
    front[0x10000:0x11000] = header(sequence - 1, "previous", _guid("data", seed, "previous"), bytes(16))
    front[0x20000:0x21000] = header(sequence, "current", data_write, log_guid)
    front[0x30000:0x40000] = front[0x40000:0x50000] = regions
    return bytes(front) + bytes(MIB) + metadata + bytes(table) + bytes(data)


def vhdx(raw: bytes, *, dynamic: bool = True, block_size: int = MIB, creator: str = "VoltQuest writer", sequence: int = 7, physical_sector: int = 4096, disk_id: uuid.UUID | None = None, data_write: uuid.UUID | None = None, log_guid: uuid.UUID | None = None) -> bytes:
    """A Hyper-V disk. ``dynamic`` leaves zero blocks out; a fixed disk stores every block.

    ``sequence`` is the number of the current header; the other header keeps the previous state with ``sequence - 1``, as
    Windows leaves it after an update. ``log_guid`` marks the log as in use, which is how a disk looks when the host stopped
    before the log was written back; this writer adds no log entries. Hyper-V itself uses blocks of 32 MiB. The small default
    keeps evidence files small and is just as valid.
    """
    _sectors(raw)
    seed, blocks = hashlib.sha256(raw).hexdigest(), {at // block_size: raw[at:at + block_size] for at in range(0, len(raw), block_size)}
    if dynamic:
        blocks = {number: block for number, block in blocks.items() if block.strip(b"\0")}
    return _vhdx_file(len(raw), blocks, block_size=block_size, flags=0 if dynamic else 1, seed=seed, creator=creator, sequence=sequence, physical_sector=physical_sector, disk_id=disk_id.bytes_le if disk_id else _guid("disk", seed),
                      data_write=data_write.bytes_le if data_write else _guid("data", seed), log_guid=log_guid.bytes_le if log_guid else bytes(16))


def vhdx_delta(parent_raw: bytes, child_raw: bytes, *, parent_name: str, parent_folder: str = "", parent_write: uuid.UUID | None = None, block_size: int = MIB, creator: str = "VoltQuest writer", sequence: int = 7, physical_sector: int = 4096, disk_id: uuid.UUID | None = None, data_write: uuid.UUID | None = None) -> bytes:
    """A differencing disk (``.avhdx``), the file Hyper-V writes to after a checkpoint. It holds only the changed sectors.

    ``parent_write`` defaults to the data write ID that ``vhdx`` or an earlier ``vhdx_delta`` gives ``parent_raw``, so a
    chain links up by itself; pass another value for a broken link. Changes are stored in units of ``physical_sector``.
    """
    _sectors(child_raw)
    if len(parent_raw) != len(child_raw):
        raise ValueError("a differencing disk has the size of its parent")
    parent_seed, seed, blocks, bitmaps, step = hashlib.sha256(parent_raw).hexdigest(), hashlib.sha256(child_raw).hexdigest(), {}, {}, physical_sector
    for start in range(0, len(child_raw), block_size):
        old, new = parent_raw[start:start + block_size], child_raw[start:start + block_size]
        changed = [at for at in range(0, len(new), step) if old[at:at + step] != new[at:at + step]]
        if not changed:
            continue
        number, stored, bits = start // block_size, bytearray(len(new)), bytearray(block_size // SECTOR // 8)
        for at in changed:
            stored[at:at + step] = new[at:at + step]
            for sector in range(at // SECTOR, (at + step) // SECTOR):
                bits[sector >> 3] |= 1 << (sector & 7)
        blocks[number] = bytes(stored)
        if len(changed) * step < block_size:
            bitmaps[number] = bytes(bits)
    linkage = str(parent_write or uuid.UUID(bytes_le=_guid("data", parent_seed)))
    pairs = {"parent_linkage": f"{{{linkage}}}", "relative_path": f".\\{parent_name}", **({"absolute_win32_path": f"\\\\?\\{parent_folder}\\{parent_name}"} if parent_folder else {})}
    index, values, first = _LOCATOR + struct.pack("<2xH", len(pairs)), b"", 20 + 12 * len(pairs)
    for key, value in pairs.items():
        key, value = key.encode("utf-16-le"), value.encode("utf-16-le")
        index += struct.pack("<IIHH", first + len(values), first + len(values) + len(key), len(key), len(value))
        values += key + value
    return _vhdx_file(len(child_raw), blocks, bitmaps=bitmaps, locator=index + values, block_size=block_size, flags=2, seed=seed, creator=creator, sequence=sequence, physical_sector=physical_sector, disk_id=disk_id.bytes_le if disk_id else _guid("disk", parent_seed),
                      data_write=data_write.bytes_le if data_write else _guid("data", seed))
