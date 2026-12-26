"""Embedded device evidence: ESP32 flash dumps and their parts, LittleFS, U-Boot images and serial logs.

Nothing written here can run on a chip: code segments hold filler bytes and readable strings. The structures around that
filler are complete, so esptool, the ESP-IDF partition and NVS tools, littlefs, cpio and file(1) read them
(scripts/forensics_cases/crosscheck/firmware.py). Standard library only.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import struct
import zlib
from typing import NamedTuple

from .clock import UTC, iso, unix

ERASED = b"\xff"
MB = 1024 * 1024


def _le32(value: int) -> bytes:
    return struct.pack("<I", value & 0xFFFFFFFF)


def _esp_crc(data: bytes) -> int:
    """CRC-32 as the ESP32 boot ROM computes it for NVS and OTA data: start value 0xFFFFFFFF."""
    return zlib.crc32(data, 0xFFFFFFFF)


def _field(text: str, size: int) -> bytes:
    data = text.encode("utf-8")
    if len(data) >= size:
        raise ValueError(f"{text!r} does not fit into a {size}-byte field")
    return data.ljust(size, b"\0")


def filler(size: int, seed: str) -> bytes:
    """Bytes that stand in for machine code: 32 fixed words in an order that depends on ``seed``.

    They start with a readable note, compress well and do nothing. The last byte of every word has its high bit set, so the
    filler adds no accidental text to a string search.
    """
    note = b"SYNTHETIC FILLER, NOT EXECUTABLE CODE\0\0\0"
    table = b"".join(hashlib.sha256(f"words {seed} {n}".encode()).digest() for n in range(4))
    words = [table[n:n + 3] + bytes([table[n + 3] | 0x80]) for n in range(0, 128, 4)]
    picks = b"".join(hashlib.sha256(f"order {seed} {n}".encode()).digest() for n in range(size // 128 + 1))
    return (note + b"".join(words[pick & 31] for pick in picks))[:size]


# -- ESP32 application and bootloader images ---------------------------------------------------------------------------

class Chip(NamedTuple):
    id: int
    bootloader: int  # flash offset of the second-stage bootloader
    drom: int  # typical addresses of an application: constants and code mapped from flash, then internal RAM
    irom: int
    dram: int
    iram: int
    mapped: tuple[tuple[int, int], ...]  # address ranges that the cache maps from flash
    boot: tuple[int, int, int]  # RAM addresses of a bootloader: data, first and second code segment
    boot_max: int


CHIPS = {
    "esp32": Chip(0, 0x1000, 0x3F400020, 0x400D0020, 0x3FFB0000, 0x40080000, ((0x3F400000, 0x3F800000), (0x400D0000, 0x40400000)), (0x3FFF0030, 0x40078000, 0x40080400), 399),
    "esp32s3": Chip(9, 0x0, 0x3C0A0020, 0x42000020, 0x3FC94000, 0x40374000, ((0x3C000000, 0x3E000000), (0x42000000, 0x44000000)), (0x3FCE2810, 0x403C8700, 0x403CB700), 99),
    "esp32c3": Chip(5, 0x0, 0x3C0A0020, 0x42000020, 0x3FC8C000, 0x40380000, ((0x3C000000, 0x3C800000), (0x42000000, 0x42800000)), (0x3FCD5820, 0x403CBF10, 0x403CE710), 199),
}
FLASH_MODES = {"qio": 0, "qout": 1, "dio": 2, "dout": 3}
FLASH_SPEEDS = {"40m": 0x0, "26m": 0x1, "20m": 0x2, "80m": 0xF}
FLASH_SIZES = {"1MB": 0, "2MB": 1, "4MB": 2, "8MB": 3, "16MB": 4}
MMU_PAGE = 0x10000


def esp_image(segments: list[tuple[int, bytes]], *, entry: int, chip: str = "esp32", flash_size: str = "4MB", flash_mode: str = "dio", flash_freq: str = "40m") -> bytes:
    """An ESP image from ``(load address, data)`` pairs, laid out like ``esptool elf2image``.

    A segment that is mapped from flash must lie at the same offset inside a 64 KB page in the file and in memory. The gap in
    front of it is filled with part of a RAM segment, or with an empty segment at address 0 when no RAM segment is left.
    """
    kind, out, count = CHIPS[chip], bytearray(24), 0
    segments = [(address, data + b"\0" * (-len(data) % 4)) for address, data in segments]
    is_mapped = lambda address: any(low <= address < high for low, high in kind.mapped)  # noqa: E731
    mapped, ram = [s for s in segments if is_mapped(s[0])], [s for s in segments if not is_mapped(s[0])]
    checksum = 0xEF

    def add(address: int, data: bytes) -> None:
        nonlocal count, checksum
        out.extend(struct.pack("<II", address, len(data)) + data)
        for byte in data:
            checksum ^= byte
        count += 1

    for address, data in mapped:
        while gap := address % MMU_PAGE - 8 - len(out) % MMU_PAGE:
            room = gap + MMU_PAGE - 8  # the filling segment has a header of its own
            room += MMU_PAGE if room < 0 else 0
            if ram and room > 8:
                start, rest = ram.pop(0)
                add(start, rest[:room])
                if rest[room:]:
                    ram.insert(0, (start + room, rest[room:]))
            else:
                add(0, b"\0" * room)
        over = (len(out) + 8 + len(data)) % MMU_PAGE
        # esptool avoids a last page with fewer than 0x24 bytes, which old ESP32 bootloaders did not map.
        add(address, data + b"\0" * (0x24 - over if chip == "esp32" and over < 0x24 else 0))
    for address, data in ram:
        add(address, data)
    if count > 16:
        raise ValueError("an ESP image has at most 16 segments")
    out[:24] = struct.pack("<BBBBIB3xHBHH4xB", 0xE9, count, FLASH_MODES[flash_mode], FLASH_SIZES[flash_size] << 4 | FLASH_SPEEDS[flash_freq], entry, 0xEE, kind.id, 0, 0, kind.boot_max, 1)
    out += b"\0" * (15 - len(out) % 16) + bytes([checksum])
    return bytes(out) + hashlib.sha256(out).digest()


def _c_date(moment: dt.datetime, tz: dt.tzinfo) -> tuple[str, str]:
    """The compiler's __DATE__ and __TIME__: local time of the build computer, without a zone."""
    local = moment.astimezone(tz)
    return f"{local.strftime('%b')} {local.day:2d} {local.year}", local.strftime("%H:%M:%S")


APP_STRINGS = ["I (%lu) %s: %s", "W (%lu) %s: retry %d of %d", "E (%lu) %s: failed with 0x%x", "wifi:connected with %s, channel %d", "got ip:%s, mask:%s, gw:%s", "/storage/config.json", "/storage/telemetry.csv", "assert failed: %s %s:%d (%s)"]


def esp_app_image(project: str, version: str, compiled: dt.datetime, *, tz: dt.tzinfo = UTC, idf: str = "v5.3.1", strings: list[str] | tuple = (), code_size: int = 48 * 1024, patches: list[tuple[int, int]] | tuple = (), chip: str = "esp32", flash_size: str = "4MB", secure_version: int = 0, elf_sha256: bytes | None = None) -> bytes:
    """An application image: description block, readable strings and filler instead of code.

    ``compiled`` is stored as local text in ``tz`` without a zone. ``strings`` go into the constants segment (endpoints, log
    formats). Two images of one ``project`` share their filler; ``patches`` lists (offset, length) ranges of the code segment
    that differ in this version. ``elf_sha256`` stands for the ELF file of the build, which does not exist here.
    """
    where, (date, time) = CHIPS[chip], _c_date(compiled, tz)
    digest = elf_sha256 or hashlib.sha256("|".join([project, version, date, time, idf, *strings, repr(list(patches))]).encode()).digest()
    describe = struct.pack("<II8x", 0xABCD5432, secure_version) + _field(version, 32) + _field(project, 32) + _field(time, 16) + _field(date, 16) + _field(idf, 32) + digest
    constants = describe.ljust(256, b"\0") + b"".join(text.encode("utf-8") + b"\0" for text in [*strings, *APP_STRINGS])
    constants += b"\0" * (-len(constants) % 64) + filler(12 * 1024, f"{project} constants")
    code = bytearray(filler(code_size, f"{project} code"))
    for offset, length in patches:
        if not 0 <= offset < offset + length <= code_size:
            raise ValueError("a patch lies outside the code segment")
        code[offset:offset + length] = filler(length + 40, f"{project} {version} {offset}")[40:]
    ram = [(where.dram, struct.pack("<64I", *range(64)) + b"\0" * 2048), (where.iram, filler(0x404, f"{idf} vectors")), (where.iram + 0x404, filler(52 * 1024, f"{idf} iram"))]
    return esp_image([(where.drom, constants), *ram, (where.irom, bytes(code))], entry=where.iram + 0x11E8, chip=chip, flash_size=flash_size)


def esp_bootloader_image(compiled: dt.datetime, *, tz: dt.tzinfo = UTC, idf: str = "v5.3.1", chip: str = "esp32", flash_size: str = "4MB") -> bytes:
    """A second-stage bootloader image with its description block (ESP-IDF 5.x) and filler."""
    data, first, second = CHIPS[chip].boot
    describe = bytes([0x50, 0, 0, 0]) + _le32(1) + _field(idf, 32) + _field(" ".join(_c_date(compiled, tz)), 24) + b"\0" * 16
    strings = b"".join(text.encode() + b"\0" for text in ["I (%lu) %s: ESP-IDF %s 2nd stage bootloader", "Loaded app from partition at offset 0x%lx", "ota data partition invalid, falling back to factory"])
    return esp_image([(data, describe + strings + filler(6 * 1024, f"{idf} boot data")), (first, filler(15 * 1024, f"{idf} boot first")), (second, filler(3 * 1024, f"{idf} boot second"))], entry=second + 0x240, chip=chip, flash_size=flash_size)


# -- ESP32 partition table, OTA data and whole flash dumps -------------------------------------------------------------

PARTITION_TYPES = {"app": 0, "data": 1}
PARTITION_SUBTYPES = {
    "app": {"factory": 0x00, "test": 0x20, **{f"ota_{n}": 0x10 + n for n in range(16)}},
    "data": {"ota": 0x00, "phy": 0x01, "nvs": 0x02, "coredump": 0x03, "nvs_keys": 0x04, "efuse": 0x05, "undefined": 0x06, "esphttpd": 0x80, "fat": 0x81, "spiffs": 0x82, "littlefs": 0x83},
}
TABLE_AT, SECTOR = 0x8000, 0x1000
OTA_STATES = {"new": 0, "pending": 1, "valid": 2, "invalid": 3, "aborted": 4, "undefined": 0xFFFFFFFF}


class Partition(NamedTuple):
    """One row of the partition table with its content. Without ``offset`` it follows the previous partition."""

    label: str
    type: str
    subtype: str
    size: int
    data: bytes = b""
    offset: int | None = None
    encrypted: bool = False


def place(partitions: list[Partition]) -> list[Partition]:
    """Fills in missing offsets the way gen_esp32part.py does: applications on 64 KB, data on 4 KB boundaries."""
    out, end = [], TABLE_AT + SECTOR
    for part in partitions:
        align = MMU_PAGE if part.type == "app" else SECTOR
        offset = end + (-end % align) if part.offset is None else part.offset
        if offset % align or part.size % SECTOR or offset < end:
            raise ValueError(f"partition {part.label} is misaligned or overlaps the one before it")
        if len(part.data) > part.size:
            raise ValueError(f"partition {part.label} holds {part.size} bytes, its content has {len(part.data)}")
        out.append(part._replace(offset=offset))
        end = offset + part.size
    return out


def partition_table(partitions: list[Partition], *, md5: bool = True) -> bytes:
    """The binary partition table (0xC00 bytes) with its MD5 entry."""
    rows = b"".join(struct.pack("<HBBII", 0x50AA, PARTITION_TYPES[p.type], PARTITION_SUBTYPES[p.type][p.subtype], p.offset, p.size) + _field(p.label, 17)[:16] + _le32(int(p.encrypted)) for p in place(partitions))
    if md5:
        rows += b"\xeb\xeb" + ERASED * 14 + hashlib.md5(rows).digest()
    return rows.ljust(0xC00, ERASED)


def otadata(*entries: tuple[int, str] | None) -> bytes:
    """The OTA data partition: up to two ``(sequence, state)`` entries, one per sector; None leaves a sector erased.

    The bootloader takes the entry with the highest sequence number and a valid CRC and starts slot
    ``(sequence - 1) mod number of OTA partitions``. An update writes the next number into the other sector. States other than
    "undefined" need a bootloader with rollback support.
    """
    out = bytearray(ERASED * 2 * SECTOR)
    for n, item in enumerate(entries):
        if item:
            sequence = _le32(item[0])
            out[n * SECTOR:n * SECTOR + 32] = sequence + ERASED * 20 + _le32(OTA_STATES[item[1]]) + _le32(_esp_crc(sequence))
    return bytes(out)


def overwritten(new: bytes, old: bytes) -> bytes:
    """What a slot holds when ``new`` was written over a longer ``old`` image and only the needed sectors were erased."""
    return new.ljust(-(-len(new) // SECTOR) * SECTOR, ERASED) + old[-(-len(new) // SECTOR) * SECTOR:]


def ota_layout(size: int = 4 * MB, *, nvs: bytes = b"", ota: bytes = b"", ota_0: bytes = b"", ota_1: bytes = b"", storage: bytes = b"", coredump: bytes | None = None) -> list[Partition]:
    """A common layout with two application slots and no factory application, for a 2 MB or 4 MB flash."""
    slot, data = {2 * MB: (0xC0000, 0x60000), 4 * MB: (0x180000, 0xE0000)}[size]
    return [Partition("nvs", "data", "nvs", 0x5000, nvs), Partition("otadata", "data", "ota", 0x2000, ota), Partition("ota_0", "app", "ota_0", slot, ota_0, 0x10000), Partition("ota_1", "app", "ota_1", slot, ota_1),
            Partition("storage", "data", "littlefs", data, storage), *([] if coredump is None else [Partition("coredump", "data", "coredump", 0x10000, coredump)])]


def esp32_flash(partitions: list[Partition], *, bootloader: bytes, size: int = 4 * MB, chip: str = "esp32", leftovers: list[tuple[int, bytes]] | tuple = (), table_md5: bool = True) -> bytes:
    """A full flash dump: bootloader, partition table at 0x8000, partitions and erased space.

    ``leftovers`` places ``(offset, bytes)`` outside every partition, for example one page of an older ``nvs(...)`` partition
    or an older application image from a previous layout. An offset inside a used area is refused.
    """
    flash, start = bytearray(ERASED * size), CHIPS[chip].bootloader
    used = [(start, bootloader, "bootloader"), (TABLE_AT, partition_table(partitions, md5=table_md5), "partition table")]
    used += [(p.offset, p.data.ljust(p.size, ERASED), p.label) for p in place(partitions)] + [(offset, data, "leftover") for offset, data in leftovers]
    end = 0
    for offset, data, label in sorted(used, key=lambda item: item[0]):
        if offset < end or offset + len(data) > size:
            raise ValueError(f"{label} at 0x{offset:x} overlaps another area or the end of the flash")
        flash[offset:offset + len(data)] = data
        end = offset + len(data)
    return bytes(flash)


# -- NVS, the key-value storage of ESP-IDF -----------------------------------------------------------------------------

NVS_PAGE, NVS_SLOTS = 4096, 126
NVS_INTEGERS = {"u8": (0x01, "<B"), "i8": (0x11, "<b"), "u16": (0x02, "<H"), "i16": (0x12, "<h"), "u32": (0x04, "<I"), "i32": (0x14, "<i"), "u64": (0x08, "<Q"), "i64": (0x18, "<q")}
_NVS_ACTIVE, _NVS_FULL = 0xFFFFFFFE, 0xFFFFFFFC
_NVS_STRING, _NVS_BLOB_DATA, _NVS_BLOB_INDEX, _NVS_ANY = 0x21, 0x42, 0x48, 0xFF


class _Nvs:
    """The write path of the ESP-IDF 5.3 driver (nvs_storage.cpp, nvs_page.cpp, nvs_pagemanager.cpp).

    New data always goes behind the last entry. Only then are the two state bits of the old entry cleared; its bytes stay
    until the driver recycles the page. That is what makes earlier configuration values recoverable.
    """

    def __init__(self, size: int):
        if size % NVS_PAGE or size < 3 * NVS_PAGE:
            raise ValueError("an NVS partition is a multiple of 4096 bytes and at least 0x3000")
        self.flash = bytearray(ERASED * size)
        self.free, self.used = list(range(size // NVS_PAGE)), []  # page numbers; used pages in the order of their sequence
        self.fill = [0] * len(self.free)  # first empty slot of each page
        self.names: dict[str, int] = {}
        self.values: dict[tuple[int, str], tuple] = {}  # (namespace, key) -> (kind, value, chunk numbers)
        self.where: dict[tuple[int, str, int], tuple[int, int]] = {}  # (namespace, key, chunk) -> (page, slot) of the live item
        self.sequence = 0
        self._activate()

    def _activate(self) -> None:
        self.used.append(self.free.pop(0))
        body = _le32(self.sequence) + b"\xfe" + ERASED * 19
        self.header = _le32(_NVS_ACTIVE) + body + _le32(_esp_crc(body))  # reaches the flash together with the first item
        self.sequence += 1

    def _mark(self, page: int, slot: int, bits: int) -> None:
        """Sets the state of a whole item, two bits per slot: 11 empty, 10 written, 00 erased."""
        for at in range(slot, slot + self.flash[page * NVS_PAGE + 64 + slot * 32 + 2]):
            self.flash[page * NVS_PAGE + 32 + at // 4] &= ~((bits ^ 3) << at % 4 * 2)

    def _write(self, item: bytes, name: tuple[int, str, int]) -> None:
        page, before = self.used[-1], self.where.get(name)
        slot = self.fill[page]
        if slot == 0:
            self.flash[page * NVS_PAGE:page * NVS_PAGE + 32] = self.header
        at = page * NVS_PAGE + 64 + slot * 32
        self.flash[at:at + len(item)] = item
        self._mark(page, slot, 2)
        self.fill[page] += len(item) // 32
        self.where[name] = (page, slot)
        if before:
            self._mark(*before, 0)

    def _next_page(self) -> None:
        """Closes the current page. One page always stays free: without a spare one, the page with the fewest live slots is recycled."""
        at = self.used[-1] * NVS_PAGE
        self.flash[at:at + 4] = _le32(_NVS_FULL)
        if len(self.free) >= 2:
            self._activate()
            return
        live = dict.fromkeys(self.used, 0)
        for page, slot in self.where.values():
            live[page] += self.flash[page * NVS_PAGE + 64 + slot * 32 + 2]
        victim = min(self.used, key=lambda page: live[page])
        if live[victim] == NVS_SLOTS:
            raise ValueError("the NVS partition is full")
        self._activate()
        for name, (page, slot) in sorted(self.where.items(), key=lambda item: item[1]):
            if page == victim:
                at = victim * NVS_PAGE + 64 + slot * 32
                self._write(bytes(self.flash[at:at + self.flash[at + 2] * 32]), name)
        self.flash[victim * NVS_PAGE:(victim + 1) * NVS_PAGE] = ERASED * NVS_PAGE
        self.fill[victim] = 0
        self.used.remove(victim)
        self.free.append(victim)

    def _append(self, item: bytes, name: tuple[int, str, int]) -> None:
        for attempt in range(2):
            if self.fill[self.used[-1]] + len(item) // 32 <= NVS_SLOTS:
                self._write(item, name)
                return
            if attempt == 0:
                self._next_page()
        raise ValueError("the NVS partition is full")

    @staticmethod
    def _item(ns: int, key: str, kind: int, value: bytes, *, data: bytes = b"", chunk: int = _NVS_ANY) -> bytes:
        padded = data + ERASED * (-len(data) % 32)
        first = bytes([ns, kind, 1 + len(padded) // 32, chunk])
        rest = key.encode("ascii").ljust(16, b"\0") + value.ljust(8, ERASED)
        return first + _le32(_esp_crc(first + rest)) + rest + padded

    def _sized(self, ns: int, key: str, kind: int, data: bytes, chunk: int = _NVS_ANY) -> bytes:
        return self._item(ns, key, kind, struct.pack("<HHI", len(data), 0xFFFF, _esp_crc(data)), data=data, chunk=chunk)

    def _namespace(self, name: str) -> int:
        if name not in self.names:
            index = len(self.names) + 1
            self._append(self._item(0, name, 0x01, bytes([index])), (0, name, _NVS_ANY))
            self.names[name] = index
        return self.names[name]

    def _erase(self, ns: int, key: str, chunks: list[int]) -> None:
        for chunk in chunks:
            self._mark(*self.where.pop((ns, key, chunk)), 0)

    def _blob(self, ns: int, key: str, data: bytes, start: int) -> list[int]:
        """Chunks first, the index last. A replacement uses the other chunk range (0x00 or 0x80), so both exist for a moment."""
        rest, chunks = data, []
        for _ in range(2 * len(self.fill)):
            room = max(0, NVS_SLOTS - self.fill[self.used[-1]] - 1) * 32
            if not chunks and room < 400 and (room < len(data) or room == 0):  # the driver avoids a tiny first chunk
                self._next_page()
                continue
            part, rest = rest[:room], rest[room:]
            chunks.append(start + len(chunks))
            self._append(self._sized(ns, key, _NVS_BLOB_DATA, part, chunks[-1]), (ns, key, chunks[-1]))
            if rest or room - len(part) < 32:
                self._next_page()
            if not rest:
                self._append(self._item(ns, key, _NVS_BLOB_INDEX, struct.pack("<IBB", len(data), len(chunks), start)), (ns, key, _NVS_ANY))
                return chunks
        raise ValueError(f"blob {key} does not fit into the partition")

    def change(self, namespace: str, key: str, kind: str, value=None) -> None:
        for name in (namespace, key):
            if not 0 < len(name) <= 15 or not name.isascii():
                raise ValueError(f"NVS names have 1 to 15 ASCII characters: {name!r}")
        ns = self._namespace(namespace)
        if kind == "erase":
            for name in [name for name in self.values if name[0] == ns and key in ("*", name[1])]:
                self._erase(*name, [_NVS_ANY, *self.values.pop(name)[2]])
            return
        old = self.values.get((ns, key))
        if old and old[:2] == (kind, value):
            return  # the driver does not write an unchanged value again
        if old and old[0] != kind and "blob" in (kind, old[0]):
            raise ValueError(f"{namespace}.{key}: a change between blob and another type is not modelled")
        chunks: list[int] = []
        if kind == "blob":
            chunks = self._blob(ns, key, bytes(value), 0x80 if old and 0 in old[2] else 0)
            self._erase(ns, key, old[2] if old else [])
        elif kind == "string":
            data = value.encode("utf-8") + b"\0"
            if len(data) > 4000:
                raise ValueError(f"{namespace}.{key}: a string has at most 3999 bytes")
            self._append(self._sized(ns, key, _NVS_STRING, data), (ns, key, _NVS_ANY))
        else:
            code, pattern = NVS_INTEGERS[kind]
            self._append(self._item(ns, key, code, struct.pack(pattern, value)), (ns, key, _NVS_ANY))
        self.values[ns, key] = (kind, value, chunks)


def nvs(changes: list[tuple], *, size: int = 0x6000) -> bytes:
    """An NVS partition (page format 2) after ``changes``, replayed in order the way the ESP-IDF 5.3 driver writes them.

    A change is ``(namespace, key, kind, value)`` with kind u8, i8 ... u64, i64, "string" or "blob", or
    ``(namespace, key, "erase")``; key "*" erases every key of the namespace. An updated or erased entry keeps its bytes and
    only loses its "written" state, so ``[("mqtt", "host", "string", "a.example"), ("mqtt", "host", "string", "b.example")]``
    leaves a.example readable. Many changes fill pages; the driver then recycles the emptiest one and old values disappear.
    """
    store = _Nvs(size)
    for change in changes:
        store.change(*change)
    return bytes(store.flash)


# -- LittleFS ----------------------------------------------------------------------------------------------------------

_LFS_FILE, _LFS_DIR, _LFS_SUPER, _LFS_PAIR, _LFS_INLINE, _LFS_CTZ, _LFS_ATTR = 0x001, 0x002, 0x0FF, 0x200, 0x201, 0x202, 0x300
_LFS_CREATE, _LFS_DELETE, _LFS_CRC, _LFS_FCRC, _LFS_TAIL = 0x401, 0x4FF, 0x500, 0x5FF, 0x600
_LFS_NOBODY = 0x3FF  # id of tags that belong to no file


def _lfs_crc(data: bytes, value: int = 0xFFFFFFFF) -> int:
    """littlefs uses the common CRC-32 polynomial without the final inversion."""
    return zlib.crc32(data, value ^ 0xFFFFFFFF) ^ 0xFFFFFFFF


class _LfsDir:
    """One metadata pair. A directory is a chain of pairs joined by hard tails; soft tails thread all directories."""

    def __init__(self, active: int, other: int, revision: int):
        self.active, self.other, self.revision = active, other, revision
        self.end, self.tag = 0, 0xFFFFFFFF  # where the next commit goes, and the last tag (tags are stored XOR-chained)
        self.entries: list[dict] = []  # sorted by name; the position is the id in the tags
        self.live: list[tuple[dict, int, bytes]] = []  # entry, tag type, data: the tags in force, in the order they were written
        self.tail: _LfsDir | None = None
        self.split = False

    @property
    def pair(self) -> bytes:
        return struct.pack("<II", self.active, self.other)


class _Lfs:
    """The write path of littlefs 2.11 (disk version 2.1) for creating, replacing, appending and removing files.

    Commits go behind each other in the active block of a pair. When it is full, the live entries are written to the other
    block and the full one keeps the older log. Blocks of replaced files are only reused after the allocator has gone round.
    Both effects leave earlier versions behind, as they do on a device. Moving blocks for wear levelling is left out.
    """

    def __init__(self, size: int, block_size: int, prog_size: int):
        if size % block_size or size < 4 * block_size or block_size % prog_size or block_size < 512:
            raise ValueError("the size must be a multiple of the block size, with at least four blocks")
        self.block_size, self.prog_size, self.count = block_size, prog_size, size // block_size
        self.disk = bytearray(ERASED * size)
        self.next, self.pending = 0, set()
        self.inline_max = min(512, 1022, block_size // 8)  # cache size of the ESP-IDF port, attribute limit, block / 8
        self.dirs: list[_LfsDir] = []
        self.root = self._new_dir()
        superblock = struct.pack("<6I", 0x00020001, block_size, self.count, 255, 0x7FFFFFFF, 1022)
        entry = dict(name=b"littlefs", kind=_LFS_SUPER)
        self.root.entries.append(entry)
        self.root.live = [(entry, _LFS_SUPER, b"littlefs"), (entry, _LFS_INLINE, superblock)]
        self._compact(self.root)
        self._compact(self.root)  # formatting writes both superblocks

    # blocks
    def _used(self) -> set[int]:
        used = set(self.pending)
        for directory in self.dirs:
            used |= {directory.active, directory.other}
            for entry in directory.entries:
                used |= set(entry.get("blocks", []))
        return used

    def _alloc(self) -> int:
        used = self._used()
        for step in range(self.count):
            block = (self.next + step) % self.count
            if block not in used:
                self.next = block + 1
                self.pending.add(block)
                self.disk[block * self.block_size:(block + 1) * self.block_size] = ERASED * self.block_size
                return block
        raise ValueError("the LittleFS image is full")

    def _new_dir(self) -> _LfsDir:
        """The revision continues from whatever the other block held before, so that an old copy never looks newer."""
        keep = {n: bytes(self.disk[n * self.block_size:n * self.block_size + 4]) for n in range(self.count)}
        other, active = self._alloc(), self._alloc()
        directory = _LfsDir(active, other, (struct.unpack("<I", keep[active])[0] + 512 & 0xFFFFFFFF) // 513 * 513)
        self.dirs.append(directory)
        return directory

    # metadata log
    @staticmethod
    def _tags(directory: _LfsDir, begin: int = 0) -> list[tuple[int, int, bytes]]:
        """The tags in force for the entries from ``begin`` on, numbered from 0."""
        ids = {id(entry): n for n, entry in enumerate(directory.entries[begin:])}
        return [(kind, ids[id(entry)], data) for entry, kind, data in directory.live if id(entry) in ids]

    def _append(self, block: int, at: int, last: int, crc: int, tags: list[tuple[int, int, bytes]]) -> tuple[int, int] | None:
        """Writes one commit and returns the new end and last tag, or None when it does not fit."""
        out, limit = bytearray(), self.block_size - 8
        for kind, entry, data in tags:
            tag = kind << 20 | entry << 10 | len(data)
            out += struct.pack(">I", tag ^ last) + data
            last = tag
            if at + len(out) > limit:
                return None
        off, prog = at + len(out), self.prog_size
        crc = _lfs_crc(bytes(out), crc)
        end = -(-min(off + 20, self.block_size) // prog) * prog
        while off < end:
            following = min(end - (off + 4), 0x3FE) + off + 4
            if following < end:  # one checksum tag cannot span the padding, so a second commit follows
                following = min(following, end - 20)
            if end <= following <= self.block_size - prog:  # checksum over the erased area where the next commit will go
                tag = _LFS_FCRC << 20 | _LFS_NOBODY << 10 | 8
                piece = struct.pack(">I", tag ^ last) + struct.pack("<II", prog, _lfs_crc(ERASED * prog))
                out[off - at:off - at + 12] = piece
                crc, last, off = _lfs_crc(piece, crc), tag, off + 12
            tag = _LFS_CRC << 20 | _LFS_NOBODY << 10 | following - (off + 4)
            piece = struct.pack(">I", tag ^ last)
            out[off - at:off - at + 8] = piece + _le32(_lfs_crc(piece, crc))
            out += ERASED * (following - at - len(out))
            crc, last, off = 0xFFFFFFFF, tag, following
        self.disk[block * self.block_size + at:block * self.block_size + off] = out
        return off, last

    def _room(self, directory: _LfsDir) -> bool:
        """Whether a freshly read pair takes more commits: a block filled to its last bytes does not."""
        return directory.end <= self.block_size - self.prog_size

    def _commit(self, directory: _LfsDir, tags: list[tuple[int, int, bytes]], room: bool | None = None) -> None:
        """``directory.entries`` already holds the new state; ``tags`` describe the change."""
        for kind, n, data in tags:
            if kind < 0x400:  # a name, content or attribute; an entry has one name and one content, and one attribute per type
                entry, same = directory.entries[n], 0x7FF if kind & 0x100 else 0x700
                directory.live = [tag for tag in directory.live if tag[0] is not entry or tag[1] & same != kind & same]
                directory.live.append((entry, kind, data))
        room = self._room(directory) if room is None else room
        done = self._append(directory.active, directory.end, directory.tag, 0xFFFFFFFF, tags) if room and len(directory.entries) < 0xFF else None
        if done:
            directory.end, directory.tag = done
        else:
            self._compact(directory)
        self.pending.clear()

    def _compact(self, directory: _LfsDir) -> None:
        """Writes the live entries to the other block; a directory that fills more than half a block is split first."""
        limit = min(self.block_size - 40, -(-(self.block_size // 2) // self.prog_size) * self.prog_size)
        while True:
            split, end = 0, len(directory.entries)
            while end - split > 1:
                if end - split < 0xFF and sum(4 + len(data) for _, _, data in self._tags(directory, split)) <= limit:
                    break
                split += (end - split) // 2
            if split == 0:
                break
            tail = self._new_dir()
            tail.entries, tail.live, directory.entries = directory.entries[split:], directory.live, directory.entries[:split]
            tail.tail, tail.split = directory.tail, directory.split
            directory.tail, directory.split = tail, True
            self._compact(tail)
        directory.revision = directory.revision + 1 & 0xFFFFFFFF
        target, header = directory.other, _le32(directory.revision)
        start = target * self.block_size
        self.disk[start:start + self.block_size] = header + ERASED * (self.block_size - 4)
        ids = {id(entry) for entry in directory.entries}
        directory.live = [tag for tag in directory.live if id(tag[0]) in ids]
        tags = self._tags(directory)
        if directory.tail:
            tags.append((_LFS_TAIL + directory.split, _LFS_NOBODY, directory.tail.pair))
        done = self._append(target, 4, 0xFFFFFFFF, _lfs_crc(header), tags)
        if not done:
            raise ValueError("an entry is too large for a LittleFS metadata block")
        directory.end, directory.tag = done
        directory.active, directory.other = target, directory.active

    # names
    def _find(self, head: _LfsDir, name: bytes) -> tuple[_LfsDir, int, bool]:
        """The pair and position of ``name``, or where it has to be inserted. Entries are sorted by their bytes."""
        directory = head
        while True:
            for n, entry in enumerate(directory.entries):
                if entry["kind"] != _LFS_SUPER and entry["name"] >= name:
                    return directory, n, entry["name"] == name
            if not directory.split:
                return directory, len(directory.entries), False
            directory = directory.tail

    def _parent(self, path: str) -> tuple[_LfsDir, bytes]:
        parts = [part.encode("utf-8") for part in path.strip("/").split("/")]
        if not path.startswith("/") or not all(parts) or max(map(len, parts)) > 255:
            raise ValueError(f"LittleFS paths look like /name or /dir/name: {path!r}")
        head = self.root
        for part in parts[:-1]:
            where, n, found = self._find(head, part)
            if not found:
                head = self._mkdir(head, part)
            elif where.entries[n]["kind"] != _LFS_DIR:
                raise ValueError(f"{path}: a parent is not a directory")
            else:
                head = where.entries[n]["child"]
        return head, parts[-1]

    def _mkdir(self, head: _LfsDir, name: bytes) -> _LfsDir:
        child, last = self._new_dir(), head
        while last.split:
            last = last.tail
        child.tail = last.tail
        self._compact(child)
        where, n, _ = self._find(head, name)
        last.tail = child
        if where.split:  # the thread runs through the last pair of the parent, which is another one
            self._commit(last, [(_LFS_TAIL, _LFS_NOBODY, child.pair)])
        where.entries.insert(n, dict(name=name, kind=_LFS_DIR, child=child))
        self._commit(where, [(_LFS_CREATE, n, b""), (_LFS_DIR, n, name), (_LFS_PAIR, n, child.pair), *([] if where.split else [(_LFS_TAIL, _LFS_NOBODY, child.pair)])])
        return child

    def mkdir(self, path: str) -> None:
        head, name = self._parent(path)
        if not self._find(head, name)[2]:
            self._mkdir(head, name)

    def _chain(self, data: bytes, old: dict | None) -> list[int]:
        """Blocks of a file: block n starts with ctz(n) + 1 pointers. Appending keeps the full blocks and copies the last."""
        blocks, at = [], 0
        keep = old["blocks"] if old and old["blocks"] and data.startswith(old["data"]) else []
        while at < len(data):
            n = len(blocks)
            pointers = [blocks[n - (1 << x)] for x in range((n & -n).bit_length())] if n else []
            room = self.block_size - 4 * len(pointers)
            if n < len(keep) and at + room <= len(old["data"]):
                blocks.append(keep[n])
            else:
                block = self._alloc()
                content = struct.pack(f"<{len(pointers)}I", *pointers) + data[at:at + room]
                self.disk[block * self.block_size:block * self.block_size + len(content)] = content
                blocks.append(block)
            at += room
        return blocks

    def write(self, path: str, data: bytes, attrs: dict[int, bytes]) -> None:
        head, name = self._parent(path)
        where, n, found = self._find(head, name)
        if found and where.entries[n]["kind"] != _LFS_FILE:
            raise ValueError(f"{path} is a directory")
        opened, room = where, self._room(where)  # the library checks this once, when it opens the file
        if not found:  # opening a new file commits its name with an empty content first
            where.entries.insert(n, dict(name=name, kind=_LFS_FILE, data=b"", blocks=[]))
            self._commit(where, [(_LFS_CREATE, n, b""), (_LFS_FILE, n, name), (_LFS_INLINE, n, b"")])
            if not data and not attrs:
                return  # nothing else to store: the library does not commit a second time
            where, n, _ = self._find(head, name)  # the commit may have split the directory
        entry, inline = where.entries[n], len(data) <= self.inline_max
        blocks = [] if inline else self._chain(data, entry)
        entry.update(data=data, blocks=blocks)
        content = (_LFS_INLINE, n, data) if inline else (_LFS_CTZ, n, struct.pack("<II", blocks[-1], len(data)))
        self._commit(where, [content, *((_LFS_ATTR + kind, n, value) for kind, value in attrs.items())], room if where is opened else None)

    def remove(self, path: str) -> None:
        head, name = self._parent(path)
        where, n, found = self._find(head, name)
        if not found or where.entries[n]["kind"] != _LFS_FILE:
            raise ValueError(f"{path} is not a file that can be removed")
        del where.entries[n]
        self._commit(where, [(_LFS_DELETE, n, b"")])


def littlefs(changes: list[tuple], *, size: int = 0xE0000, block_size: int = 4096, prog_size: int = 128, time_bytes: int = 8) -> bytes:
    """A LittleFS image after ``changes``, replayed in order the way littlefs writes them.

    A change is ``(path, data, modified)``: it creates the file (with its directories), replaces it, or appends to it when the
    new data starts with the old. ``data=None`` removes the file, a path that ends in "/" makes a directory. ``modified`` is an
    aware datetime, or None to leave the attribute as it is. LittleFS itself stores no times: the ESP-IDF port keeps them in
    attribute "t" as a ``time_t`` of 8 bytes (4 before ESP-IDF 5). Earlier versions stay in the metadata log and in free blocks
    until those are reused.
    """
    volume = _Lfs(size, block_size, prog_size)
    for path, data, *rest in changes:
        moment = rest[0] if rest else None
        if path.endswith("/"):
            volume.mkdir(path)
        elif data is None:
            volume.remove(path)
        else:
            volume.write(path, bytes(data), {} if moment is None else {ord("t"): unix(moment).to_bytes(time_bytes, "little")})
    return bytes(volume.disk)


# -- U-Boot images, environment and cpio -------------------------------------------------------------------------------

UIMAGE_OS = {"linux": 5, "u-boot": 17}
UIMAGE_ARCH = {"arm": 2, "x86": 3, "mips": 5, "mips64": 6, "powerpc": 7, "arm64": 22, "x86_64": 24, "xtensa": 25, "riscv": 26}
UIMAGE_KIND = {"standalone": 1, "kernel": 2, "ramdisk": 3, "multi": 4, "firmware": 5, "script": 6, "filesystem": 7}


def gzip_member(data: bytes, name: str = "") -> bytes:
    """One gzip member without a time, so that the same data always gives the same bytes (with the same zlib version)."""
    packer = zlib.compressobj(9, zlib.DEFLATED, -15)
    head = b"\x1f\x8b\x08" + bytes([8 if name else 0]) + bytes(4) + b"\x02\xff" + (name.encode("latin-1") + b"\0" if name else b"")
    return head + packer.compress(data) + packer.flush() + struct.pack("<II", zlib.crc32(data), len(data) & 0xFFFFFFFF)


def uimage(payload: bytes | list[bytes], *, name: str, created: dt.datetime, arch: str = "mips", kind: str = "ramdisk", os: str = "linux", load: int = 0, entry: int = 0, compression: str = "none") -> bytes:
    """A legacy U-Boot image: a 64-byte big-endian header with two CRCs, then the payload.

    ``created`` is what mkimage stores: SOURCE_DATE_EPOCH or the change time of its input file. ``compression="gzip"`` packs
    the payload here. Wrap ``cpio(...)`` to get a root filesystem. A list of payloads makes a multi-file image, for example a
    kernel and its root filesystem.
    """
    if isinstance(payload, list):
        kind = "multi"
    parts = [gzip_member(part) if compression == "gzip" else part for part in (payload if isinstance(payload, list) else [payload])]
    data = b"".join(part + bytes(-len(part) % 4) for part in parts[:-1]) + parts[-1]
    if kind in ("multi", "script"):  # these begin with the list of lengths
        data = struct.pack(f">{len(parts) + 1}I", *map(len, parts), 0) + data
    codes = bytes([UIMAGE_OS[os], UIMAGE_ARCH[arch], UIMAGE_KIND[kind], {"none": 0, "gzip": 1}[compression]])
    fields = struct.pack(">5I", unix(created), len(data), load, entry, zlib.crc32(data)) + codes + _field(name, 32)
    crc = zlib.crc32(struct.pack(">II", 0x27051956, 0) + fields)
    return struct.pack(">II", 0x27051956, crc) + fields + data


def uboot_env(variables: dict[str, str], *, size: int = 0x2000, flags: int | None = None, pad: int = 0x00, big_endian: bool = False) -> bytes:
    """A U-Boot environment area: CRC-32, then ``name=value`` texts that end in NUL, an empty text and padding.

    With ``flags`` the area is one copy of a redundant pair: put two of them behind each other, and the copy with the higher
    number is the one in force, so the other one shows the variables before the last ``saveenv``. ``saveenv`` pads with 0x00
    and sorts the names; mkenvimage pads with 0xFF and keeps their order.
    """
    data = b"".join(f"{key}={value}".encode("utf-8") + b"\0" for key, value in variables.items()) + b"\0"
    room = size - 4 - (flags is not None)
    if len(data) > room or any("=" in key or not key for key in variables):
        raise ValueError("the environment does not fit, or a name is empty or contains '='")
    data += bytes([pad]) * (room - len(data))
    return zlib.crc32(data).to_bytes(4, "big" if big_endian else "little") + (b"" if flags is None else bytes([flags])) + data


def cpio(entries: list[tuple], *, uid: int = 0, gid: int = 0) -> bytes:
    """A cpio archive in the "newc" format of Linux root filesystems.

    An entry is ``(path, content, modified)`` or ``(path, content, modified, mode)``. ``bytes`` make a file, ``str`` a symbolic
    link to that target, ``None`` a directory. Directories that are only implied get the time of their first entry.
    """
    listed, everything = {path.strip("/") for path, *_ in entries}, []
    for path, content, modified, *mode in entries:
        parts = path.strip("/").split("/")
        for n in range(1, len(parts)):
            parent = "/".join(parts[:n])
            if parent not in listed:
                listed.add(parent)
                everything.append((parent, None, modified, 0o755))
        everything.append((path.strip("/"), content, modified, mode[0] if mode else 0o755 if content is None else 0o777 if isinstance(content, str) else 0o644))
    out = bytearray()
    for number, (path, content, modified, mode) in enumerate([*everything, ("TRAILER!!!", b"", None, 0)], 1):
        data = content.encode("utf-8") if isinstance(content, str) else content or b""
        kind = 0 if modified is None else 0o040000 if content is None else 0o120000 if isinstance(content, str) else 0o100000
        name = path.encode("utf-8") + b"\0"
        fields = (0 if modified is None else number, kind | mode, uid, gid, 2 if kind == 0o040000 else 1, unix(modified) if modified else 0, len(data), 0, 0, 0, 0, len(name), 0)
        out += b"070701" + "".join(f"{value:08X}" for value in fields).encode("ascii") + name
        out += bytes(-len(out) % 4) + data
        out += bytes(-len(out) % 4)
    return bytes(out + bytes(-len(out) % 512))


# -- Serial console and telemetry --------------------------------------------------------------------------------------

RESETS = {
    "POWERON_RESET": 0x1, "SW_RESET": 0x3, "DEEPSLEEP_RESET": 0x5, "TG0WDT_SYS_RESET": 0x7, "TG1WDT_SYS_RESET": 0x8, "RTCWDT_SYS_RESET": 0x9, "SW_CPU_RESET": 0xC,
    "RTCWDT_CPU_RESET": 0xD, "EXT_CPU_RESET": 0xE, "RTCWDT_BROWN_OUT_RESET": 0xF, "RTCWDT_RTC_RESET": 0x10,
}  # esp_restart() and a panic end in SW_CPU_RESET, the brownout detector of ESP-IDF 5 in SW_RESET
BROWNOUT = "I BOD: Brownout detector was triggered"  # printed from an interrupt handler, so without a time


class UartBoot(NamedTuple):
    """One start of the device.

    ``started`` is the moment of the reset, which the log calls 0 ms. A line is ``(moment, level, tag, message)``, or
    ``(moment, text)`` for output without a prefix, such as ``BROWNOUT`` or a panic. ``slot`` is the partition that starts.
    """
    started: dt.datetime
    reset: str
    slot: str
    lines: list[tuple]


class UartLog(NamedTuple):
    text: str
    moments: list[dt.datetime]  # the true time of every line, for the answers of a case


def _segments(image: bytes) -> list[tuple[int, int, int]]:
    """(load address, size, offset of the segment header) of an ESP image."""
    out, at = [], 24
    for _ in range(image[1]):
        address, size = struct.unpack_from("<II", image, at)
        out.append((address, size, at))
        at += 8 + size
    return out


def _boot_text(flash: bytes, slot: str, reset: str) -> list[tuple[int, str]]:
    """What an ESP32 prints before the application starts, as (ms, line). Names, sizes and addresses come from the dump."""
    lines, clock = [], 27.0

    def log(tag: str, message: str, work: float = 0) -> None:
        nonlocal clock
        lines.append((int(clock), f"I ({int(clock)}) {tag}: {message}"))
        clock += len(lines[-1][1]) * 10 / 115.2 + work  # the console blocks until the line is out: 10 bits per character

    boot = flash[0x1000:0x8000]
    text = lambda at, size: flash[at:at + size].split(b"\0")[0].decode("ascii")
    lines += [(0, "ets Jun  8 2016 00:22:57"), (0, ""), (0, f"rst:0x{RESETS[reset]:x} ({reset}),boot:0x13 (SPI_FAST_FLASH_BOOT)"), (0, "configsip: 0, SPIWP:0xee"), (0, "clk_drv:0x00,q_drv:0x00,d_drv:0x00,cs0_drv:0x00,hd_drv:0x00,wp_drv:0x00"), (0, "mode:DIO, clock div:2")]
    lines += [(0, f"load:0x{address:08x},len:{size}") for address, size, _ in _segments(boot)] + [(0, f"entry 0x{struct.unpack_from('<I', boot, 4)[0]:08x}")]
    log("boot", f"ESP-IDF {text(0x1028, 32)} 2nd stage bootloader")
    log("boot", f"compile time {text(0x1048, 24)}")
    log("boot", "Multicore bootloader")
    log("boot", "chip revision: v3.1")
    log("boot", "Enabling RNG early entropy source...")
    log("boot", "Partition Table:")
    log("boot", "## Label            Usage          Type ST Offset   Length")
    usage = {(0, 0): "factory app", (0, 0x20): "test app", (1, 0): "OTA data", (1, 1): "RF data", (1, 2): "WiFi data", (1, 4): "NVS keys", (1, 5): "efuse"}
    found = None
    for n in range(95):
        row = flash[TABLE_AT + 32 * n:TABLE_AT + 32 * n + 32]
        if row[:2] != b"\xaa\x50":
            break
        kind, subtype, offset, size = struct.unpack_from("<BBII", row, 2)
        label = row[12:28].split(b"\0")[0].decode("ascii")
        found = offset if label == slot else found
        log("boot", f"{n:2d} {label:<16} {usage.get((kind, subtype), 'OTA app' if kind == 0 and 0x10 <= subtype < 0x20 else 'Unknown data' if kind == 1 else 'unknown'):<16} {kind:02x} {subtype:02x} {offset:08x} {size:08x}")
    log("boot", "End of partition table")
    if found is None:
        raise ValueError(f"the flash dump has no partition {slot}")
    for n, (address, size, at) in enumerate(_segments(flash[found:])):
        mapped = 0x3F400000 <= address < 0x3F800000 or 0x400D0000 <= address < 0x40400000
        log("esp_image", f"segment {n}: paddr={found + at + 8:08x} vaddr={address:08x} size={size:05x}h ({size:6d}) {'map' if mapped else 'load' if address else ''}", size / 2000)
    log("boot", f"Loaded app from partition at offset 0x{found:x}")
    log("boot", "Disabling RNG early entropy source...")
    log("cpu_start", "Multicore app", 9)
    log("cpu_start", "Pro cpu start user code")
    log("cpu_start", "cpu freq: 160000000 Hz")
    about = found + 32
    log("app_init", "Application information:")
    log("app_init", f"Project name:     {text(about + 48, 32)}")
    log("app_init", f"App version:      {text(about + 16, 32)}")
    log("app_init", f"Compile time:     {text(about + 96, 16)} {text(about + 80, 16)}")
    log("app_init", f"ELF file SHA256:  {flash[about + 144:about + 176].hex()[:9]}...")
    log("app_init", f"ESP-IDF:          {text(about + 112, 32)}")
    log("main_task", "Started on CPU0", 10)
    log("main_task", "Calling app_main()")
    return lines


def uart_log(boots: list[UartBoot], *, flash: bytes, host_tz: dt.tzinfo | None = None) -> UartLog:
    """The serial console of an ESP32 with ESP-IDF 5.3: ROM banner, bootloader, then the lines of the application.

    Every start repeats the partition table, the segments and the version of its ``slot`` from ``flash`` (a dump for the
    ESP32, bootloader at 0x1000), so the log and the dump agree. The boot messages are modelled on ESP-IDF, not complete.

    The device counts milliseconds since its reset. To give learners an anchor, let one line print the date (a time server
    message, for example), or pass ``host_tz``: then each line starts with the local time of the recording computer, as with
    ``idf.py monitor --timestamps``.
    """
    lines: list[tuple[dt.datetime, str]] = []
    for boot in boots:
        before = _boot_text(flash, boot.slot, boot.reset)
        lines += [(boot.started + dt.timedelta(milliseconds=ms), line) for ms, line in before]
        last = before[-1][0]
        for moment, *rest in boot.lines:
            ms = (moment - boot.started) // dt.timedelta(milliseconds=1)
            if ms < last:
                raise ValueError(f"a console line at {ms} ms is earlier than the line before it ({last} ms after the reset)")
            last = ms
            lines += [(moment, line) for line in (rest[0].split("\n") if len(rest) == 1 else [f"{rest[0]} ({ms}) {rest[1]}: {rest[2]}"])]
    if any(later[0] < earlier[0] for earlier, later in zip(lines, lines[1:])):
        raise ValueError("a start of the device is earlier than the last line before it")
    prefix = (lambda moment: moment.astimezone(host_tz).strftime("%Y-%m-%d %H:%M:%S ")) if host_tz else (lambda moment: "")
    return UartLog("".join(f"{prefix(moment)}{line}".rstrip() + "\r\n" for moment, line in lines), [moment for moment, _ in lines])


def telemetry_csv(columns: list[str], rows: list[tuple], *, seconds: bool = False) -> bytes:
    """Measurements as a device logs them. The first value of a row is its moment: ISO text in UTC, or Unix seconds."""
    text = [",".join(["timestamp", *columns])]
    for moment, *values in rows:
        if len(values) != len(columns):
            raise ValueError("a row needs one value for each column")
        text.append(",".join([str(unix(moment)) if seconds else iso(moment), *map(str, values)]))
    return ("\n".join(text) + "\n").encode("ascii")
